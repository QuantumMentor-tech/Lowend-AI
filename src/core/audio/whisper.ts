// whisper.cpp integration: run the binary, parse its JSON, normalise to words.
// The binary and model are user-supplied (see docs); a missing binary produces
// a clear, actionable error instead of a mystery failure.
import type { TimedWord } from './srt';

export interface WhisperResult {
  words: TimedWord[];
  text: string;
  language?: string;
}

export class WhisperUnavailableError extends Error {
  readonly binPath: string;
  constructor(binPath: string) {
    super(
      'whisper.cpp binary not found at "' +
        binPath +
        '". Install a whisper.cpp release (MIT) and a model, then set both paths in Settings -> Narration.',
    );
    this.name = 'WhisperUnavailableError';
    this.binPath = binPath;
  }
}

export class WhisperFailedError extends Error {
  readonly stderr: string;
  constructor(message: string, stderr = '') {
    super(message);
    this.name = 'WhisperFailedError';
    this.stderr = stderr;
  }
}

function toSeconds(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    // Offsets are milliseconds, timestamps are seconds: values above 1000 are ms.
    return value > 1000 ? value / 1000 : value;
  }
  if (typeof value === 'string') {
    const match = /^(\d+):(\d{2}):(\d{2})[.,](\d{1,3})$/.exec(value.trim());
    if (match) {
      return (
        Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number(match[4].padEnd(3, '0')) / 1000
      );
    }
    const num = Number(value);
    return Number.isFinite(num) ? toSeconds(num) : null;
  }
  return null;
}

function pickStart(item: Record<string, unknown>): number | null {
  const offsets = item.offsets as Record<string, unknown> | undefined;
  const timestamps = item.timestamps as Record<string, unknown> | undefined;
  return (
    toSeconds(timestamps?.from) ?? toSeconds(offsets?.from) ?? toSeconds(item.start) ?? toSeconds(item.from) ?? null
  );
}

function pickEnd(item: Record<string, unknown>): number | null {
  const offsets = item.offsets as Record<string, unknown> | undefined;
  const timestamps = item.timestamps as Record<string, unknown> | undefined;
  return toSeconds(timestamps?.to) ?? toSeconds(offsets?.to) ?? toSeconds(item.end) ?? toSeconds(item.to) ?? null;
}

function textOf(item: Record<string, unknown>): string {
  const raw = item.text ?? item.word ?? '';
  return typeof raw === 'string' ? raw.trim() : '';
}

/** Spread a segment's text evenly across its duration (last-resort fallback). */
function spreadWords(text: string, start: number, end: number): TimedWord[] {
  const parts = text.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return [];
  const step = Math.max(0.01, (end - start) / parts.length);
  return parts.map((word, i) => ({ text: word, start: start + i * step, end: start + (i + 1) * step }));
}

/**
 * Accepts the several JSON shapes whisper.cpp can emit (plain JSON and the
 * full token JSON) and returns a flat, ordered word list.
 */
export function parseWhisperJson(raw: unknown): WhisperResult {
  const root = (raw ?? {}) as Record<string, unknown>;
  const words: TimedWord[] = [];
  let language: string | undefined;

  const result = root.result as Record<string, unknown> | undefined;
  const transcription = root.transcription ?? result?.transcription;
  const segments = root.segments ?? result?.segments;

  const pushSegment = (segmentRaw: unknown) => {
    const segment = (segmentRaw ?? {}) as Record<string, unknown>;
    const start = pickStart(segment) ?? 0;
    const end = pickEnd(segment) ?? start;
    const tokens = segment.tokens ?? segment.words;
    if (Array.isArray(tokens) && tokens.length > 0) {
      for (const tokenRaw of tokens) {
        const token = (tokenRaw ?? {}) as Record<string, unknown>;
        const text = textOf(token);
        if (!text) continue;
        if (/^\[.*\]$/.test(text)) continue;
        const tStart = pickStart(token) ?? start;
        const tEnd = pickEnd(token) ?? tStart;
        words.push({ text, start: tStart, end: Math.max(tEnd, tStart + 0.01) });
      }
      return;
    }
    words.push(...spreadWords(textOf(segment), start, end));
  };

  if (Array.isArray(transcription)) {
    for (const segment of transcription) pushSegment(segment);
  } else if (Array.isArray(segments)) {
    for (const segment of segments) pushSegment(segment);
  } else if (Array.isArray(root.words)) {
    for (const tokenRaw of root.words as unknown[]) {
      const token = (tokenRaw ?? {}) as Record<string, unknown>;
      const text = textOf(token);
      const start = pickStart(token);
      const end = pickEnd(token);
      if (text && start !== null && end !== null) words.push({ text, start, end });
    }
  }

  if (typeof root.language === 'string') language = root.language;

  // Merge punctuation tokens that whisper emits separately ('word' then ',').
  const cleaned: TimedWord[] = [];
  for (const word of words) {
    const previous = cleaned[cleaned.length - 1];
    if (previous && /^[,.;:!?]$/.test(word.text)) {
      previous.text += word.text;
      previous.end = Math.max(previous.end, word.end);
    } else {
      cleaned.push({ ...word });
    }
  }

  cleaned.sort((a, b) => a.start - b.start);
  return { words: cleaned, text: cleaned.map((w) => w.text).join(' '), language };
}

export interface WhisperRunnerOptions {
  binPath: string;
  modelPath: string;
  language?: string;
  /** Runs the binary; injected so tests never need a real build. */
  exec(file: string, args: string[]): Promise<{ code: number; stdout: string; stderr: string }>;
  readFile(file: string): Promise<string>;
  /** Base path for the -of output (without extension). */
  outputBase: string;
  exists?(file: string): Promise<boolean>;
}

/** Transcribe one audio file with whisper.cpp and return word timestamps. */
export async function transcribeAudio(audioPath: string, options: WhisperRunnerOptions): Promise<WhisperResult> {
  if (options.exists) {
    const binOk = await options.exists(options.binPath);
    const modelOk = await options.exists(options.modelPath);
    if (!binOk) throw new WhisperUnavailableError(options.binPath);
    if (!modelOk) throw new WhisperFailedError('whisper.cpp model not found at "' + options.modelPath + '".');
  }

  const args = [
    '-m',
    options.modelPath,
    '-f',
    audioPath,
    '-ojf',
    '-of',
    options.outputBase,
    '--language',
    options.language ?? 'en',
    '--no-prints',
  ];
  const run = await options.exec(options.binPath, args);
  if (run.code !== 0) {
    throw new WhisperFailedError('whisper.cpp exited with code ' + run.code, run.stderr.slice(0, 2000));
  }

  const json = await options.readFile(options.outputBase + '.json');
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new WhisperFailedError('whisper.cpp produced unreadable JSON');
  }
  const result = parseWhisperJson(parsed);
  if (result.words.length === 0) {
    throw new WhisperFailedError('whisper.cpp returned no words');
  }
  return result;
}

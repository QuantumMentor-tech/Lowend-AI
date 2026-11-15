// Word timestamps -> caption cues -> SRT. Pure and testable.

export interface TimedWord {
  text: string;
  start: number;
  end: number;
}

export interface CaptionCue {
  start: number;
  end: number;
  text: string;
}

export interface CueOptions {
  /** Soft limit on characters per line. */
  maxChars?: number;
  /** Hard limit on cue length in seconds. */
  maxDurationSec?: number;
  /** Break when the pause between words is longer than this. */
  maxGapSec?: number;
}

const DEFAULTS: Required<CueOptions> = { maxChars: 42, maxDurationSec: 6, maxGapSec: 1.5 };

/** Group words into readable cues, preferring sentence ends. */
export function groupWordsIntoCues(words: TimedWord[], options: CueOptions = {}): CaptionCue[] {
  const opts = { ...DEFAULTS, ...options };
  const cues: CaptionCue[] = [];
  let current: TimedWord[] = [];

  const flush = () => {
    if (current.length === 0) return;
    cues.push({
      start: current[0].start,
      end: current[current.length - 1].end,
      text: current
        .map((w) => w.text)
        .join(' ')
        .trim(),
    });
    current = [];
  };

  for (const word of words) {
    if (!word || !word.text.trim()) continue;
    if (current.length > 0) {
      const prev = current[current.length - 1];
      const textLen = current.reduce((n, w) => n + w.text.length + 1, 0);
      const tooLong = textLen + word.text.length > opts.maxChars;
      const tooSlow = word.end - current[0].start > opts.maxDurationSec;
      const longPause = word.start - prev.end > opts.maxGapSec;
      if (tooLong || tooSlow || longPause) flush();
    }
    current.push(word);
    const longEnough = current.reduce((n, w) => n + w.text.length + 1, 0) >= 18;
    if (/[.!?…]["'”’)]?$/.test(word.text) && longEnough) flush();
  }
  flush();
  return cues;
}

export function toSrtTime(seconds: number): string {
  const total = Math.max(0, Math.round(seconds * 1000));
  const ms = total % 1000;
  const s = Math.floor(total / 1000) % 60;
  const m = Math.floor(total / 60000) % 60;
  const h = Math.floor(total / 3600000);
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return pad(h) + ':' + pad(m) + ':' + pad(s) + ',' + pad(ms, 3);
}

export function buildSrt(cues: CaptionCue[]): string {
  return cues
    .map((cue, i) => i + 1 + '\n' + toSrtTime(cue.start) + ' --> ' + toSrtTime(cue.end) + '\n' + cue.text + '\n')
    .join('\n');
}

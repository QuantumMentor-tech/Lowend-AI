// Runs FFmpeg for a compiled timeline, writes the .srt (and the styled .ass when
// the Look tab styled the captions), streams progress with an ETA learned from
// previous renders on this machine, and records the speed.
import { buildSrt, groupWordsIntoCues } from '../audio/srt';
import type { RenderProgress, RenderResult, Timeline } from '../../shared/timeline';
import { buildAss, captionCues, captionsActive } from '../look/captions';
import { compileTimeline } from './compiler';
import { stageFonts } from './fonts';
import type { EncoderChoice } from './encoders';
import type { RenderStatsStore } from './stats';

export interface RunOptions {
  onLine(line: string): void;
  signal?: AbortSignal;
  /** Working directory: the output folder, so the subtitles filter sees one file name. */
  cwd?: string;
}

export interface RenderDeps {
  ffmpegPath: string;
  machine: string;
  stats: RenderStatsStore;
  mkdirp(dir: string): Promise<void>;
  writeFile(file: string, data: string | Uint8Array): Promise<void>;
  /** Reads a font file so it can be copied next to the output. Optional. */
  readFile?(file: string): Promise<Uint8Array>;
  exists?(file: string): Promise<boolean>;
  run(file: string, args: string[], options: RunOptions): Promise<{ code: number; stdout: string; stderr: string }>;
  onProgress?(progress: RenderProgress): void;
  now?(): number;
  log?(message: string): void;
}

function tail(text: string, limit = 1200): string {
  const trimmed = text.trim();
  return trimmed.length > limit ? '...' + trimmed.slice(-limit) : trimmed;
}

/** Parse an ffmpeg -progress line into seconds. */
export function progressSeconds(line: string): number | null {
  const match = /^(?:out_time_us|out_time_ms)=(\d+)/.exec(line.trim());
  if (match) return Number(match[1]) / 1_000_000;
  const stamp = /^out_time=(\d+):(\d{2}):(\d{2})\.(\d+)/.exec(line.trim());
  if (stamp) {
    return Number(stamp[1]) * 3600 + Number(stamp[2]) * 60 + Number(stamp[3]) + Number('0.' + stamp[4]);
  }
  return null;
}

/** Parse `speed=1.24x` from a -progress line. */
export function progressSpeed(line: string): number | null {
  const match = /^speed=\s*([\d.]+)x/.exec(line.trim());
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) && value > 0 ? value : null;
}

export async function renderTimeline(
  deps: RenderDeps,
  input: Timeline,
  encoder: EncoderChoice,
  signal?: AbortSignal,
): Promise<RenderResult> {
  const now = deps.now ?? Date.now;
  await deps.mkdirp(dirNameOf(input.output.mp4Path));

  // Fonts are copied next to the output first, so the filter graph can name them
  // relatively. A missing font is a warning, never a failed render.
  const staged = deps.readFile
    ? await stageFonts({ mkdirp: deps.mkdirp, readFile: deps.readFile, writeFile: deps.writeFile }, input)
    : { timeline: input, copied: [], warnings: [] as string[] };
  const timeline = staged.timeline;
  for (const warning of staged.warnings) deps.log?.(warning);

  const cues = groupWordsIntoCues(timeline.tracks.captions);
  await deps.writeFile(timeline.output.srtPath, cues.length > 0 ? buildSrt(cues) : '\n');
  deps.log?.('captions: ' + cues.length + ' cues');

  // The styled track is what actually gets burned in; the SRT above stays as a
  // sidecar for uploads. Writing it always keeps the compiler's input stable.
  if (timeline.look && captionsActive(timeline.look.captions, timeline.tracks.captions)) {
    const styled = captionCues(timeline.tracks.captions, timeline.look.captions.maxWords);
    await deps.writeFile(
      timeline.output.assPath,
      buildAss(styled, timeline.look.captions, {
        width: timeline.width,
        height: timeline.height,
        durationSec: timeline.durationSec,
      }),
    );
    deps.log?.('styled captions: ' + styled.length + ' cues (' + timeline.look.captions.style + ')');
  } else {
    await deps.writeFile(timeline.output.assPath, '\n');
  }

  const compiled = compileTimeline(timeline, encoder);
  const startedAt = now();
  const learned = deps.stats.throughput(deps.machine, timeline.width, timeline.height);
  let liveSpeed: number | null = null;
  let lastEmit = 0;

  const result = await deps.run(deps.ffmpegPath, compiled.args, {
    cwd: compiled.cwd,
    signal,
    onLine: (line) => {
      const speed = progressSpeed(line);
      if (speed !== null) liveSpeed = speed;
      const seconds = progressSeconds(line);
      if (seconds === null) return;
      const fraction = Math.max(0, Math.min(1, seconds / Math.max(0.1, compiled.durationSec)));
      const at = now();
      // Keep UI updates cheap; always send the final one.
      if (at - lastEmit < 900 && fraction < 1) return;
      lastEmit = at;
      // Prefer a speed FFmpeg just reported, otherwise the learned average.
      const throughput = liveSpeed ?? learned;
      deps.onProgress?.({
        fraction,
        seconds,
        message:
          'Rendering ' +
          Math.round(fraction * 100) +
          '% (' +
          seconds.toFixed(0) +
          '/' +
          compiled.durationSec.toFixed(0) +
          's)',
        etaSec:
          throughput && fraction > 0.01 ? Math.max(0, Math.round((compiled.durationSec - seconds) / throughput)) : null,
      });
    },
  });

  const wallSec = Math.max(0.001, (now() - startedAt) / 1000);
  if (result.code !== 0) {
    throw new Error('FFmpeg failed (exit ' + result.code + '): ' + tail(result.stderr));
  }

  deps.stats.record({
    machine: deps.machine,
    width: timeline.width,
    height: timeline.height,
    encoder: encoder.name,
    outputSeconds: compiled.durationSec,
    wallSeconds: wallSec,
    now: now(),
  });
  deps.onProgress?.({
    fraction: 1,
    seconds: compiled.durationSec,
    message: 'Rendered in ' + wallSec.toFixed(1) + 's',
    etaSec: 0,
  });

  return {
    mp4Path: timeline.output.mp4Path,
    srtPath: timeline.output.srtPath,
    durationSec: compiled.durationSec,
    wallSec,
    encoder: encoder.name,
    command: compiled.command,
  };
}

function dirNameOf(file: string): string {
  const index = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'));
  return index > 0 ? file.slice(0, index) : '.';
}

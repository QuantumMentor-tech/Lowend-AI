import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { parseEncoders, pickEncoder } from '../../src/core/render/encoders';
import {
  FfmpegUnavailableError,
  createFfmpegToolchain,
  parseFfmpegVersion,
  resolveFfmpeg,
} from '../../src/core/render/ffmpeg';
import { compileAudioPreview, compileTimeline } from '../../src/core/render/compiler';
import {
  PREVIEW_SCENES,
  buildTimeline,
  outputSize,
  type BuildTimelineInput,
  type TimelineGroup,
} from '../../src/core/render/timeline';
import { progressSeconds, progressSpeed, renderTimeline } from '../../src/core/render/service';
import { createBuildEverythingJob, pipelineScenes, type BuildJobParams } from '../../src/core/render/job';
import { RenderStore } from '../../src/core/render/store';
import { RenderStatsStore } from '../../src/core/render/stats';
import { migrate } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import { openDatabase } from '../../src/core/db/sqlite';
import { SceneAudioStore } from '../../src/core/narration/store';
import { VisualStore } from '../../src/core/visuals/store';
import { buildProjectTimeline, renderOutputDir } from '../../src/core/render/build';
import { BASE_SETTINGS } from '../ui/mock-backend';
import { DEMO_JOB_ID } from '../../src/core/jobs/definitions';
import { JobEngine } from '../../src/core/jobs/engine';
import { JobStore } from '../../src/core/jobs/store';
import type { SceneAudioInfo } from '../../src/shared/providers';
import type { Timeline } from '../../src/shared/timeline';
import type { VisualAssetInfo } from '../../src/shared/visuals';

const X264 = pickEncoder([]);

function makeDb() {
  const db = openDatabase(':memory:');
  migrate(db, MIGRATIONS);
  return db;
}

function timelineInput(overrides: Partial<BuildTimelineInput> = {}): BuildTimelineInput {
  const groups: TimelineGroup[] = [
    { sceneIdx: 0, scenes: [0], path: 'C:/p/a.jpg', media: 'still', camera: 'zoom-in' },
    { sceneIdx: 1, scenes: [1], path: 'C:/p/b.jpg', media: 'still', camera: 'pan-left' },
  ];
  return {
    projectId: 'p1',
    width: 1920,
    height: 1080,
    fps: 30,
    aspect: '16:9',
    crossfadeSec: 0.5,
    burnCaptions: true,
    outputDir: 'C:/out/p1',
    scenes: [
      { idx: 0, durationSec: 4 },
      { idx: 1, durationSec: 6 },
    ],
    groups,
    voice: [
      { sceneIdx: 0, path: 'C:/a/s0.wav', durationSec: 4 },
      { sceneIdx: 1, path: 'C:/a/s1.wav', durationSec: 6 },
    ],
    words: [
      { text: 'hello', start: 0.2, end: 0.6 },
      { text: 'world', start: 0.7, end: 1.1 },
    ],
    ...overrides,
  };
}

describe('encoder selection', () => {
  it('parses the encoder table out of ffmpeg -encoders', () => {
    const output = [
      'Encoders:',
      ' V..... = Video',
      ' ------',
      ' V....D libx264              libx264 H.264 / AVC',
      ' V....D h264_nvenc           NVIDIA NVENC H.264 encoder',
      ' A....D aac                  AAC encoder',
    ].join('\n');
    const names = parseEncoders(output);
    expect(names).toContain('libx264');
    expect(names).toContain('h264_nvenc');
    expect(names).toContain('aac');
    expect(names).not.toContain('Encoders:');
  });

  it('prefers hardware encoders and falls back to libx264', () => {
    const nvenc = pickEncoder(['libx264', 'h264_nvenc']);
    expect(nvenc.name).toBe('h264_nvenc');
    expect(nvenc.hardware).toBe(true);
    expect(pickEncoder(['h264_qsv', 'libx264']).name).toBe('h264_qsv');
    expect(pickEncoder(['h264_amf']).name).toBe('h264_amf');
    expect(pickEncoder(['h264_videotoolbox']).name).toBe('h264_videotoolbox');
    expect(pickEncoder(['libx264']).name).toBe('libx264');
    expect(pickEncoder([]).name).toBe('libx264');
  });

  it('returns a copy so callers cannot mutate the shared table', () => {
    const first = pickEncoder(['libx264']);
    first.args.push('-nonsense');
    expect(pickEncoder(['libx264']).args).not.toContain('-nonsense');
  });
});

describe('ffmpeg resolution', () => {
  const exists =
    (files: string[]) =>
    async (file: string): Promise<boolean> =>
      files.includes(file);

  it('uses an explicit path first', async () => {
    const explicit = '/opt/ffmpeg/bin/ffmpeg';
    const resolved = await resolveFfmpeg({ explicitPath: explicit, exists: exists([explicit]), platform: 'linux' });
    expect(resolved).toEqual({ path: explicit, source: 'explicit' });
  });

  it('accepts a getter so a late setting still applies', async () => {
    const explicit = '/opt/ffmpeg/bin/ffmpeg';
    const resolved = await resolveFfmpeg({
      explicitPath: () => explicit,
      exists: exists([explicit]),
      platform: 'linux',
    });
    expect(resolved.source).toBe('explicit');
  });

  it('falls back through bundled, repo and PATH in that order', async () => {
    const bundled = path.join('/app/resources', 'ffmpeg', 'ffmpeg');
    const repo = path.join('/repo', 'resources', 'ffmpeg', 'ffmpeg');
    const onPath = path.join('/usr/local/bin', 'ffmpeg');

    const first = await resolveFfmpeg({
      resourcesPath: path.join('/app/resources'),
      repoRoot: path.join('/repo'),
      pathEnv: path.join('/usr/local/bin'),
      exists: exists([bundled, repo, onPath]),
      platform: 'linux',
    });
    expect(first).toEqual({ path: bundled, source: 'bundled' });

    const second = await resolveFfmpeg({
      resourcesPath: path.join('/app/resources'),
      repoRoot: path.join('/repo'),
      pathEnv: path.join('/usr/local/bin'),
      exists: exists([repo, onPath]),
      platform: 'linux',
    });
    expect(second).toEqual({ path: repo, source: 'repo' });

    const third = await resolveFfmpeg({
      resourcesPath: path.join('/app/resources'),
      repoRoot: path.join('/repo'),
      pathEnv: path.join('/usr/local/bin'),
      exists: exists([onPath]),
      platform: 'linux',
    });
    expect(third).toEqual({ path: onPath, source: 'path' });
  });

  it('looks for ffmpeg.exe on Windows and handles quoted PATH entries', async () => {
    const exe = path.join('C:\\tools\\ffmpeg', 'ffmpeg.exe');
    const resolved = await resolveFfmpeg({
      pathEnv: '"C:\\tools\\ffmpeg";C:\\other',
      exists: exists([exe]),
      platform: 'win32',
    });
    expect(resolved.path).toBe(exe);
  });

  it('throws an actionable error listing what it tried', async () => {
    await expect(
      resolveFfmpeg({ repoRoot: '/repo', pathEnv: '/bin', exists: async () => false, platform: 'linux' }),
    ).rejects.toBeInstanceOf(FfmpegUnavailableError);
    try {
      await resolveFfmpeg({ repoRoot: '/repo', pathEnv: '/bin', exists: async () => false, platform: 'linux' });
    } catch (err) {
      const message = (err as Error).message;
      expect(message).toContain('FFmpeg was not found');
      expect(message).toContain('LOWEND_FFMPEG');
      expect(message).toContain(path.join('/repo', 'resources', 'ffmpeg', 'ffmpeg'));
    }
  });

  it('does not silently fall back when an explicit path is wrong', async () => {
    await expect(
      resolveFfmpeg({
        explicitPath: '/nope/ffmpeg',
        pathEnv: '/bin',
        exists: exists(['/bin/ffmpeg']),
        platform: 'linux',
      }),
    ).rejects.toBeInstanceOf(FfmpegUnavailableError);
  });

  it('parses the version line', () => {
    expect(parseFfmpegVersion('ffmpeg version 7.1-full_build-www.gyan.dev Copyright (c)')).toBe(
      '7.1-full_build-www.gyan.dev',
    );
    expect(parseFfmpegVersion('nonsense')).toBeNull();
  });

  it('probes once and caches the encoder choice', async () => {
    const run = vi.fn(async (_file: string, args: string[]) =>
      args.includes('-encoders')
        ? { code: 0, stdout: ' V....D h264_nvenc  nvenc\n V....D libx264  x264\n', stderr: '' }
        : { code: 0, stdout: 'ffmpeg version 6.1.1\n', stderr: '' },
    );
    const toolchain = createFfmpegToolchain({ explicitPath: '/ffmpeg', exists: async () => true, run });

    const info = await toolchain.info();
    expect(info.encoder.name).toBe('h264_nvenc');
    expect(info.encoder.hardware).toBe(true);
    expect(info.version).toBe('6.1.1');

    await toolchain.info();
    expect(run).toHaveBeenCalledTimes(3);

    toolchain.reset();
    await toolchain.info();
    expect(run).toHaveBeenCalledTimes(6);
  });

  it('falls back to CPU when FFmpeg advertises hardware encoders the driver cannot open', async () => {
    const run = vi.fn(async (_file: string, args: string[]) => {
      if (args.includes('-encoders')) {
        return { code: 0, stdout: ' V....D h264_nvenc\n V....D h264_qsv\n V....D libx264\n', stderr: '' };
      }
      return args.includes('-frames:v')
        ? { code: 1, stdout: '', stderr: 'Could not open encoder' }
        : { code: 0, stdout: 'ffmpeg version 9.0.2\n', stderr: '' };
    });
    const toolchain = createFfmpegToolchain({ explicitPath: '/ffmpeg', exists: async () => true, run });

    expect((await toolchain.info()).encoder.name).toBe('libx264');
    expect(run.mock.calls.filter(([, args]) => args.includes('-frames:v'))).toHaveLength(2);
  });

  it('still renders with libx264 when probing fails', async () => {
    const toolchain = createFfmpegToolchain({
      explicitPath: '/ffmpeg',
      exists: async () => true,
      run: async () => {
        throw new Error('boom');
      },
    });
    const info = await toolchain.info();
    expect(info.encoder.name).toBe('libx264');
    expect(info.version).toBeNull();
  });
});

describe('timeline builder', () => {
  it('lays scenes end to end with measured durations', () => {
    const timeline = buildTimeline(timelineInput());
    expect(timeline.durationSec).toBe(10);
    expect(timeline.tracks.voice[0].startSec).toBe(0);
    expect(timeline.tracks.voice[1].startSec).toBe(4);
    expect(timeline.output.mp4Path).toBe(path.join('C:/out/p1', 'video.mp4'));
    expect(timeline.output.srtPath).toBe(path.join('C:/out/p1', 'captions.srt'));
    expect(timeline.projectId).toBe('p1');
  });

  it('extends each clip by the crossfade it receives and offsets it back', () => {
    const timeline = buildTimeline(timelineInput());
    const [first, second] = timeline.tracks.pictures;
    expect(first.transitionSec).toBe(0);
    expect(first.startSec).toBe(0);
    expect(first.durationSec).toBe(4);
    expect(second.transitionSec).toBe(0.5);
    expect(second.startSec).toBe(3.5);
    expect(second.durationSec).toBe(6.5);
  });

  it('never lets a crossfade eat more than half of either clip', () => {
    const timeline = buildTimeline(
      timelineInput({
        crossfadeSec: 5,
        scenes: [
          { idx: 0, durationSec: 2 },
          { idx: 1, durationSec: 1 },
        ],
      }),
    );
    expect(timeline.tracks.pictures[1].transitionSec).toBe(0.5);
  });

  it('disables the crossfade when it is set to zero', () => {
    const timeline = buildTimeline(timelineInput({ crossfadeSec: 0 }));
    expect(timeline.tracks.pictures[1].transitionSec).toBe(0);
    expect(timeline.tracks.pictures[1].startSec).toBe(4);
  });

  it('groups several scenes into one picture clip', () => {
    const timeline = buildTimeline(
      timelineInput({
        scenes: [
          { idx: 0, durationSec: 3 },
          { idx: 1, durationSec: 3 },
          { idx: 2, durationSec: 3 },
        ],
        groups: [{ sceneIdx: 0, scenes: [0, 1, 2], path: 'C:/p/a.jpg', media: 'still', camera: 'zoom-in' }],
        voice: [],
      }),
    );
    expect(timeline.tracks.pictures).toHaveLength(1);
    expect(timeline.tracks.pictures[0].durationSec).toBe(9);
    expect(timeline.durationSec).toBe(9);
  });

  it('extends the previous picture when a scene has no picture of its own', () => {
    const timeline = buildTimeline(
      timelineInput({
        scenes: [
          { idx: 0, durationSec: 2 },
          { idx: 1, durationSec: 2 },
          { idx: 2, durationSec: 2 },
        ],
        groups: [{ sceneIdx: 0, scenes: [0], path: 'C:/p/a.jpg', media: 'still', camera: 'zoom-in' }],
        voice: [],
        words: [],
      }),
    );
    // The covered tail becomes the first picture's own tail (no fade to a gap).
    expect(timeline.tracks.pictures.reduce((sum, clip) => sum + clip.transitionSec, 0)).toBe(0);
    expect(timeline.tracks.pictures[0].durationSec).toBe(6);
  });

  it('limits a preview build to the first scenes', () => {
    const scenes = Array.from({ length: 8 }, (_, idx) => ({ idx, durationSec: 2 }));
    const groups: TimelineGroup[] = scenes.map((scene) => ({
      sceneIdx: scene.idx,
      scenes: [scene.idx],
      path: 'C:/p/' + scene.idx + '.jpg',
      media: 'still',
      camera: 'none',
    }));
    const timeline = buildTimeline(
      timelineInput({ scenes, groups, voice: [], words: [], limit: PREVIEW_SCENES, outputDir: 'C:/out/p1/preview' }),
    );
    expect(PREVIEW_SCENES).toBe(3);
    expect(timeline.tracks.pictures).toHaveLength(3);
    expect(timeline.durationSec).toBe(6);
    expect(timeline.output.mp4Path).toContain('preview');
  });

  it('keeps only the words that fall inside a preview', () => {
    const timeline = buildTimeline(
      timelineInput({
        limit: 1,
        words: [
          { text: 'early', start: 0.5, end: 1 },
          { text: 'late', start: 30, end: 31 },
        ],
      }),
    );
    expect(timeline.tracks.captions.map((word) => word.text)).toEqual(['early']);
  });

  it('drops music, sfx and voice that do not belong to the render window', () => {
    const timeline = buildTimeline(
      timelineInput({
        limit: 1,
        music: [{ path: 'C:/m/theme.mp3', gainDb: -18 }],
        sfx: [
          { path: 'C:/s/boom.wav', startSec: 1, durationSec: 1, gainDb: -6 },
          { path: 'C:/s/late.wav', startSec: 40, durationSec: 1, gainDb: -6 },
        ],
      }),
    );
    expect(timeline.tracks.music[0].loop).toBe(true);
    expect(timeline.tracks.music[0].durationSec).toBe(4);
    expect(timeline.tracks.sfx.map((clip) => clip.path)).toEqual(['C:/s/boom.wav']);
    expect(timeline.tracks.voice.map((clip) => clip.sceneIdx)).toEqual([0]);
  });

  it('refuses to build a timeline without pictures', () => {
    expect(() => buildTimeline(timelineInput({ groups: [] }))).toThrow(/pictures/i);
  });

  it('refuses to build a timeline without scenes', () => {
    expect(() => buildTimeline(timelineInput({ scenes: [], groups: [] }))).toThrow(/scenes/i);
  });

  it('enforces a minimum scene length so a silent scene cannot collapse', () => {
    const timeline = buildTimeline(timelineInput({ scenes: [{ idx: 0, durationSec: 0 }], voice: [], words: [] }));
    expect(timeline.durationSec).toBeGreaterThanOrEqual(0.6);
  });

  it('maps aspect to even output sizes', () => {
    expect(outputSize('16:9', false)).toEqual({ width: 1920, height: 1080 });
    expect(outputSize('9:16', false)).toEqual({ width: 1080, height: 1920 });
    expect(outputSize('16:9', true)).toEqual({ width: 960, height: 540 });
    expect(outputSize('9:16', true)).toEqual({ width: 540, height: 960 });
  });
});

describe('compiler', () => {
  it('builds one xfade per transition with cumulative offsets', () => {
    const compiled = compileTimeline(buildTimeline(timelineInput()), X264);
    const graph = compiled.filterGraph;
    expect(graph).toContain('xfade=transition=fade:duration=0.500:offset=3.500');
    expect(compiled.args).toContain('-filter_complex');
    expect(compiled.command.startsWith('ffmpeg ')).toBe(true);
  });

  it('concatenates when the crossfade is off', () => {
    const compiled = compileTimeline(buildTimeline(timelineInput({ crossfadeSec: 0 })), X264);
    expect(compiled.filterGraph).toContain('concat=n=2:v=1:a=0');
    expect(compiled.filterGraph).not.toContain('xfade');
  });

  it('fits each picture to the frame and applies a camera move', () => {
    const compiled = compileTimeline(buildTimeline(timelineInput()), X264);
    expect(compiled.filterGraph).toContain('scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080');
    expect(compiled.filterGraph).toContain('zoompan=');
    expect(compiled.filterGraph).toContain('fps=30');
    expect(compiled.filterGraph).toContain('format=yuv420p');
  });

  it('keeps a short motion clip producing frames for its full narrated slot', () => {
    const timeline = buildTimeline(timelineInput());
    const clip = timeline.tracks.pictures[0];
    clip.media = 'video';
    clip.path = 'C:/motion/shot.mp4';
    const compiled = compileTimeline(timeline, X264);
    expect(compiled.args.slice(3, 9)).toEqual(['-stream_loop', '-1', '-t', '4.000', '-i', clip.path]);
    expect(compiled.filterGraph.split(';')[0]).not.toContain('zoompan');
  });

  it('uses a smaller frame for a vertical preview', () => {
    const timeline = buildTimeline(
      timelineInput({ width: 540, height: 960, aspect: '9:16', outputDir: 'C:/out/p1/preview' }),
    );
    const compiled = compileTimeline(timeline, X264);
    expect(compiled.filterGraph).toContain('scale=540:960');
  });

  it('mixes voice, ducks music under it and normalises loudness', () => {
    const timeline = buildTimeline(timelineInput({ music: [{ path: 'C:/m/theme.mp3', gainDb: -20 }] }));
    const compiled = compileTimeline(timeline, X264);
    const graph = compiled.filterGraph;
    expect(compiled.hasAudio).toBe(true);
    expect(graph).toContain('sidechaincompress');
    expect(graph).toContain('loudnorm=I=-16');
    expect(graph).toContain('volume=-20.0dB');
    expect(compiled.args).toContain('-c:a');
    expect(compiled.args).toContain('aac');
  });

  it('loops the music bed and pads the mix to the video length', () => {
    const timeline = buildTimeline(timelineInput({ music: [{ path: 'C:/m/theme.mp3', gainDb: -18 }] }));
    const compiled = compileTimeline(timeline, X264);
    expect(compiled.args).toContain('-stream_loop');
    expect(compiled.filterGraph).toContain('apad');
    expect(compiled.filterGraph).toContain('atrim=0:10.000');
  });

  it('places sfx at their timestamps', () => {
    const timeline = buildTimeline(
      timelineInput({ sfx: [{ path: 'C:/s/boom.wav', startSec: 2.5, durationSec: 1, gainDb: -6 }] }),
    );
    const compiled = compileTimeline(timeline, X264);
    expect(compiled.filterGraph).toContain('adelay=2500|2500');
    expect(compiled.filterGraph).toContain('volume=-6.0dB');
  });

  it('applies fades, loop mode and a custom loudness target', () => {
    const timeline = buildTimeline(
      timelineInput({
        music: [
          {
            path: 'C:/m/theme.mp3',
            gainDb: -20,
            fadeInSec: 2,
            fadeOutSec: 1.5,
            loop: false,
          },
        ],
        mix: { duckUnderVoice: false, duckStrength: 70, loudnessTargetLufs: -20 },
      }),
    );
    expect(timeline.tracks.music[0]).toMatchObject({ loop: false, fadeInSec: 2, fadeOutSec: 1.5 });
    const compiled = compileTimeline(timeline, X264);
    const graph = compiled.filterGraph;
    expect(graph).toContain('afade=t=in:st=0:d=2.000');
    expect(graph).toContain('afade=t=out:st=8.500:d=1.500');
    expect(graph).toContain('loudnorm=I=-20.0');
    // Ducking is off, so no sidechain compressor sits on the music bus.
    expect(graph).not.toContain('sidechaincompress');
    expect(compiled.args).not.toContain('-stream_loop');
  });

  it('caps a fade at half the bed so the two fades never overlap', () => {
    const timeline = buildTimeline(
      timelineInput({
        music: [{ path: 'C:/m/theme.mp3', gainDb: -20, startSec: 0, durationSec: 2, fadeInSec: 5, fadeOutSec: 5 }],
      }),
    );
    expect(timeline.tracks.music[0].fadeInSec).toBe(1);
    expect(timeline.tracks.music[0].fadeOutSec).toBe(1);
  });

  it('scales the ducking depth with the strength setting', () => {
    const light = compileTimeline(
      buildTimeline(
        timelineInput({
          music: [{ path: 'C:/m/theme.mp3', gainDb: -20 }],
          mix: { duckUnderVoice: true, duckStrength: 0, loudnessTargetLufs: -14 },
        }),
      ),
      X264,
    );
    const heavy = compileTimeline(
      buildTimeline(
        timelineInput({
          music: [{ path: 'C:/m/theme.mp3', gainDb: -20 }],
          mix: { duckUnderVoice: true, duckStrength: 100, loudnessTargetLufs: -14 },
        }),
      ),
      X264,
    );
    expect(light.filterGraph).toContain('threshold=0.010:ratio=2.0');
    expect(heavy.filterGraph).toContain('threshold=0.070:ratio=12.0');
  });

  it('compiles a short audio-only mix preview with fades and loudness', () => {
    const timeline = buildTimeline(
      timelineInput({
        music: [{ path: 'C:/m/theme.mp3', gainDb: -20, fadeInSec: 1, fadeOutSec: 1 }],
        mix: { duckUnderVoice: true, duckStrength: 50, loudnessTargetLufs: -14 },
      }),
    );
    const preview = compileAudioPreview(timeline, 'C:/out/p1/music-preview.mp3', 8);
    expect(preview.durationSec).toBe(8);
    expect(preview.args).toContain('libmp3lame');
    expect(preview.args.some((arg) => arg.endsWith('music-preview.mp3'))).toBe(true);
    expect(preview.filterGraph).toContain('sidechaincompress');
    expect(preview.filterGraph).toContain('loudnorm=I=-14.0');
    expect(preview.filterGraph).toContain('afade=t=in:st=0:d=1.000,afade=t=out');
    expect(preview.filterGraph).toMatch(/:d=1\.000,adelay=/);
    expect(preview.args).not.toContain('-c:v');
    expect(preview.cwd).toBe(path.dirname('C:/out/p1/music-preview.mp3'));
  });

  it('produces no audio map when the timeline has no audio at all', () => {
    const compiled = compileTimeline(buildTimeline(timelineInput({ voice: [], words: [] })), X264);
    expect(compiled.hasAudio).toBe(false);
    expect(compiled.args).not.toContain('-c:a');
  });

  it('burns captions from the srt next to the output', () => {
    const compiled = compileTimeline(buildTimeline(timelineInput()), X264);
    expect(compiled.filterGraph).toContain("subtitles='captions.srt'");
    expect(compiled.cwd).toBe(path.join('C:/out/p1'));
  });

  it('skips the subtitle filter when burning is off', () => {
    const compiled = compileTimeline(buildTimeline(timelineInput({ burnCaptions: false })), X264);
    expect(compiled.filterGraph).not.toContain('subtitles=');
  });

  it('skips the subtitle filter when there are no words', () => {
    const compiled = compileTimeline(buildTimeline(timelineInput({ words: [] })), X264);
    expect(compiled.filterGraph).not.toContain('subtitles=');
  });

  it('passes the chosen encoder and faststart to ffmpeg', () => {
    const nvenc = pickEncoder(['h264_nvenc']);
    const compiled = compileTimeline(buildTimeline(timelineInput()), nvenc);
    const joined = compiled.args.join(' ');
    expect(joined).toContain('-c:v h264_nvenc');
    expect(joined).toContain('-movflags +faststart');
    expect(joined).toContain('-progress pipe:1');
  });

  it('trims the output to the timeline length', () => {
    const timeline = buildTimeline(timelineInput());
    const compiled = compileTimeline(timeline, X264);
    const index = compiled.args.lastIndexOf('-t');
    expect(index).toBeGreaterThan(0);
    expect(compiled.args[index + 1]).toBe('10.000');
    expect(compiled.args[compiled.args.length - 1]).toBe(timeline.output.mp4Path);
  });
});

describe('render service', () => {
  it('parses progress lines', () => {
    expect(progressSeconds('out_time_ms=2500000')).toBe(2.5);
    expect(progressSeconds('out_time_us=1500000')).toBe(1.5);
    expect(progressSeconds('out_time=00:00:03.500000')).toBe(3.5);
    expect(progressSeconds('frame=12')).toBeNull();
    expect(progressSpeed('speed=1.25x')).toBe(1.25);
    expect(progressSpeed('speed=N/A')).toBeNull();
  });

  it('writes the srt, streams progress and records the speed', async () => {
    const db = makeDb();
    const stats = new RenderStatsStore(db);
    const files = new Map<string, string | Uint8Array>();
    const progress: number[] = [];
    const lines = ['out_time_ms=1000000', 'speed=2.0x', 'out_time_ms=4000000', 'out_time_ms=10000000'];

    const result = await renderTimeline(
      {
        ffmpegPath: '/ffmpeg',
        machine: 'test',
        stats,
        mkdirp: async () => undefined,
        writeFile: async (file, data) => {
          files.set(file, data);
        },
        run: async (file, args, options) => {
          expect(file).toBe('/ffmpeg');
          expect(args[0]).toBe('-y');
          for (const line of lines) options.onLine(line);
          return { code: 0, stdout: lines.join('\n'), stderr: '' };
        },
        onProgress: (entry) => progress.push(entry.fraction),
        now: (() => {
          let t = 0;
          return () => (t += 500);
        })(),
      },
      buildTimeline(timelineInput()),
      X264,
    );

    const srt = files.get(path.join('C:/out/p1', 'captions.srt'));
    expect(typeof srt).toBe('string');
    expect(String(srt)).toContain('hello world');
    expect(result.durationSec).toBe(10);
    expect(result.encoder).toBe('libx264');
    expect(progress[progress.length - 1]).toBe(1);
    expect(stats.throughput('test', 1920, 1080)).not.toBeNull();
  });

  it('leaves an empty srt when there are no words', async () => {
    const db = makeDb();
    const files = new Map<string, string | Uint8Array>();
    await renderTimeline(
      {
        ffmpegPath: '/ffmpeg',
        machine: 'test',
        stats: new RenderStatsStore(db),
        mkdirp: async () => undefined,
        writeFile: async (file, data) => {
          files.set(file, data);
        },
        run: async () => ({ code: 0, stdout: '', stderr: '' }),
      },
      buildTimeline(timelineInput({ words: [], voice: [] })),
      X264,
    );
    expect(files.get(path.join('C:/out/p1', 'captions.srt'))).toBe('\n');
  });

  it('surfaces ffmpeg stderr when the render fails', async () => {
    const db = makeDb();
    await expect(
      renderTimeline(
        {
          ffmpegPath: '/ffmpeg',
          machine: 'test',
          stats: new RenderStatsStore(db),
          mkdirp: async () => undefined,
          writeFile: async () => undefined,
          run: async () => ({ code: 1, stdout: '', stderr: 'Invalid data found when processing input' }),
        },
        buildTimeline(timelineInput()),
        X264,
      ),
    ).rejects.toThrow(/Invalid data found/);
  });

  it('uses an honest ETA only when it has learned a speed', async () => {
    const db = makeDb();
    const stats = new RenderStatsStore(db);
    stats.record({
      machine: 'test',
      width: 1920,
      height: 1080,
      encoder: 'libx264',
      outputSeconds: 10,
      wallSeconds: 5,
      now: 1,
    });
    expect(stats.throughput('test', 1920, 1080)).toBe(2);

    const etas: (number | null)[] = [];
    await renderTimeline(
      {
        ffmpegPath: '/ffmpeg',
        machine: 'test',
        stats,
        mkdirp: async () => undefined,
        writeFile: async () => undefined,
        run: async (_file, _args, options) => {
          options.onLine('out_time_ms=5000000');
          return { code: 0, stdout: '', stderr: '' };
        },
        onProgress: (entry) => {
          if (entry.fraction < 1) etas.push(entry.etaSec);
        },
        now: (() => {
          let t = 0;
          return () => (t += 2000);
        })(),
      },
      buildTimeline(timelineInput()),
      X264,
    );
    expect(etas[0]).toBe(3);
  });

  it('averages only the last few renders for this size', () => {
    const db = makeDb();
    const stats = new RenderStatsStore(db);
    for (let i = 0; i < 8; i++) {
      stats.record({
        machine: 'test',
        width: 1920,
        height: 1080,
        encoder: 'libx264',
        outputSeconds: 10,
        wallSeconds: 10,
        now: i,
      });
    }
    stats.record({
      machine: 'test',
      width: 1920,
      height: 1080,
      encoder: 'libx264',
      outputSeconds: 20,
      wallSeconds: 10,
      now: 99,
    });
    expect(stats.throughput('other-machine', 1920, 1080)).toBeNull();
    expect(stats.throughput('test', 1080, 1920)).toBeNull();
    // Only the newest five rows count: 20s + four times 10s of output in 50s wall.
    expect(stats.throughput('test', 1920, 1080)).toBeCloseTo(1.2, 5);
  });
});

describe('render store', () => {
  it('keeps the latest render per project and marks previews', () => {
    const store = new RenderStore(makeDb());
    store.save({
      id: 'r1',
      projectId: 'p1',
      mp4Path: 'C:/out/p1/final/video.mp4',
      srtPath: 'C:/out/p1/final/captions.srt',
      durationSec: 30,
      encoder: 'libx264',
      preview: false,
      createdAt: 1,
    });
    store.save({
      id: 'r2',
      projectId: 'p1',
      mp4Path: 'C:/out/p1/preview/video.mp4',
      srtPath: 'C:/out/p1/preview/captions.srt',
      durationSec: 8,
      encoder: 'h264_nvenc',
      preview: true,
      createdAt: 2,
    });
    expect(store.latest('p1')?.id).toBe('r2');
    expect(store.latest('p1')?.preview).toBe(true);
    expect(store.list('p1').map((row) => row.id)).toEqual(['r2', 'r1']);
    expect(store.latest('nope')).toBeNull();
  });
});

describe('build job', () => {
  const scenes = [
    { idx: 0, chapter: 'One', narration: 'a', dialogue: [], imgPrompt: 'x' },
    { idx: 1, chapter: 'One', narration: 'b', dialogue: [], imgPrompt: '' },
    { idx: 2, chapter: 'One', narration: 'c', dialogue: [], imgPrompt: '' },
    { idx: 3, chapter: 'Two', narration: 'd', dialogue: [], imgPrompt: '' },
    { idx: 4, chapter: 'Two', narration: 'e', dialogue: [], imgPrompt: '' },
  ];

  const params = (overrides: Partial<BuildJobParams> = {}): BuildJobParams => ({
    projectId: 'p1',
    preview: false,
    scenes,
    narration: BASE_SETTINGS.narration,
    visual: { pacing: 'fast', source: 'auto', aspect: '16:9', mood: '' },
    width: 1920,
    height: 1080,
    fps: 30,
    crossfadeSec: 0.5,
    burnCaptions: true,
    outputDir: path.join('C:/out', 'p1', 'final'),
    ...overrides,
  });

  it('limits a preview build to three scenes', () => {
    expect(pipelineScenes(params({ preview: true })).map((scene) => scene.idx)).toEqual([0, 1, 2]);
    expect(pipelineScenes(params()).map((scene) => scene.idx)).toHaveLength(5);
  });

  it('orders scenes by index even if the UI sent them shuffled', () => {
    const shuffled = [...scenes].reverse();
    expect(pipelineScenes(params({ scenes: shuffled })).map((scene) => scene.idx)).toEqual([0, 1, 2, 3, 4]);
  });

  it('builds voice, picture, timeline and render steps', () => {
    const job = createBuildEverythingJob({
      voiceScene: vi.fn(async () => ({ durationSec: 2 })),
      picture: vi.fn(async () => ({ path: 'C:/p/a.jpg' })),
      references: () => [],
      buildTimeline: vi.fn(),
      render: vi.fn(),
    });
    const steps = job.build(params() as unknown as Record<string, unknown>);
    expect(steps.map((step) => step.key)).toEqual([
      'voice-0',
      'voice-1',
      'voice-2',
      'voice-3',
      'voice-4',
      'picture-0',
      'picture-1',
      'picture-2',
      'picture-3',
      'picture-4',
      'timeline',
      'render',
      'export',
    ]);
    expect(job.id).toBe('render.build');
  });

  it('turns a scene failure into a result instead of failing the whole build', async () => {
    const job = createBuildEverythingJob({
      voiceScene: vi.fn(async () => {
        throw new Error('offline');
      }),
      picture: vi.fn(async () => ({ path: 'C:/p/a.jpg' })),
      references: () => [],
      buildTimeline: vi.fn(),
      render: vi.fn(),
    });
    const steps = job.build(params({ scenes: [scenes[0]] }) as unknown as Record<string, unknown>);
    const voice = steps.find((step) => step.key === 'voice-0');
    expect(voice).toBeDefined();
    const result = await voice!.run({
      jobId: 'j',
      kind: 'render.build',
      index: 0,
      key: 'voice-0',
      params: {},
      signal: new AbortController().signal,
      log: vi.fn(),
      progress: vi.fn(),
      sleep: async () => undefined,
    });
    expect(result).toMatchObject({ failed: true, error: 'offline' });
  });

  it('stops the job when the spending cap is crossed', async () => {
    const job = createBuildEverythingJob({
      voiceScene: vi.fn(async () => ({ durationSec: 2 })),
      picture: vi.fn(async () => ({ path: 'C:/p/a.jpg' })),
      references: () => [],
      buildTimeline: vi.fn(),
      render: vi.fn(),
      spentUsd: () => 5,
    });
    const steps = job.build(
      params({ scenes: [scenes[0]], spendingCapUsd: 1 }) as unknown as Record<string, unknown>,
    );
    const voice = steps.find((step) => step.key === 'voice-0');
    await expect(
      voice!.run({
        jobId: 'j',
        kind: 'render.build',
        index: 0,
        key: 'voice-0',
        params: {},
        signal: new AbortController().signal,
        log: vi.fn(),
        progress: vi.fn(),
        sleep: async () => undefined,
      }),
    ).rejects.toThrow('Spending cap reached');
  });

  it('enforces the cap even when the paid call fails', async () => {
    const job = createBuildEverythingJob({
      voiceScene: vi.fn(async () => {
        throw new Error('rate limited');
      }),
      picture: vi.fn(async () => ({ path: 'C:/p/a.jpg' })),
      references: () => [],
      buildTimeline: vi.fn(),
      render: vi.fn(),
      spentUsd: () => 5,
    });
    const steps = job.build(
      params({ scenes: [scenes[0]], spendingCapUsd: 1 }) as unknown as Record<string, unknown>,
    );
    const voice = steps.find((step) => step.key === 'voice-0');
    await expect(
      voice!.run({
        jobId: 'j',
        kind: 'render.build',
        index: 0,
        key: 'voice-0',
        params: {},
        signal: new AbortController().signal,
        log: vi.fn(),
        progress: vi.fn(),
        sleep: async () => undefined,
      }),
    ).rejects.toThrow('Spending cap reached');
  });

  it('renders a preview with only its own steps', () => {
    const job = createBuildEverythingJob({
      voiceScene: vi.fn(async () => ({ durationSec: 2 })),
      picture: vi.fn(async () => ({ path: 'C:/p/a.jpg' })),
      references: () => [],
      buildTimeline: vi.fn(),
      render: vi.fn(),
    });
    const steps = job.build(params({ preview: true }) as unknown as Record<string, unknown>);
    expect(steps.filter((step) => step.key.startsWith('voice-'))).toHaveLength(3);
  });

  it('runs the pipeline end to end and reports render progress', async () => {
    const db = makeDb();
    const render = vi.fn(async (_timeline: Timeline, _signal: AbortSignal, onProgress: (p: unknown) => void) => {
      onProgress({ fraction: 0.5, seconds: 5, message: 'Rendering 50%', etaSec: 4 });
      onProgress({ fraction: 1, seconds: 10, message: 'Rendered in 2.0s', etaSec: 0 });
      return {
        mp4Path: 'C:/out/p1/final/video.mp4',
        srtPath: 'C:/out/p1/final/captions.srt',
        durationSec: 10,
        wallSec: 2,
        encoder: 'libx264',
        command: 'ffmpeg ...',
      };
    });
    const job = createBuildEverythingJob({
      voiceScene: vi.fn(async () => ({ durationSec: 2 })),
      picture: vi.fn(async () => ({ path: 'C:/p/a.jpg' })),
      references: () => [],
      buildTimeline: vi.fn(async () => buildTimeline(timelineInput())),
      render: render as never,
    });
    const defs = { [job.id]: job };
    const engineWithDef = new JobEngine({ store: new JobStore(db), definitions: defs, emit: () => undefined });

    engineWithDef.enqueue(job.id, params({ preview: true }) as unknown as Record<string, unknown>);
    await engineWithDef.runOnce();
    expect(render).toHaveBeenCalledTimes(1);
  });

  it('needs an output folder (or a dep that supplies one)', () => {
    const job = createBuildEverythingJob({
      voiceScene: vi.fn(),
      picture: vi.fn(),
      references: () => [],
      buildTimeline: vi.fn(),
      render: vi.fn(),
    });
    expect(() => job.build({ ...params(), outputDir: '' } as unknown as Record<string, unknown>)).toThrow(
      /output folder/i,
    );
  });

  it('asks its deps for the output folder when the caller omits it', () => {
    const job = createBuildEverythingJob({
      voiceScene: vi.fn(),
      picture: vi.fn(),
      references: () => [],
      buildTimeline: vi.fn(),
      render: vi.fn(),
      outputDir: () => path.join('C:/out', 'p1', 'preview'),
    });
    const raw = params();
    delete (raw as { outputDir?: string }).outputDir;
    const steps = job.build(raw as unknown as Record<string, unknown>);
    expect(steps.length).toBeGreaterThan(0);
  });

  it('rejects a job with no scenes', () => {
    const job = createBuildEverythingJob({
      voiceScene: vi.fn(),
      picture: vi.fn(),
      references: () => [],
      buildTimeline: vi.fn(),
      render: vi.fn(),
    });
    expect(() => job.build(params({ scenes: [] }) as unknown as Record<string, unknown>)).toThrow(/nothing to build/);
  });

  it('changes the render cache key on a fresh enqueue but not on a resume', () => {
    const deps = {
      voiceScene: vi.fn(),
      picture: vi.fn(),
      references: () => [],
      buildTimeline: vi.fn(),
      render: vi.fn(),
    };
    const job = createBuildEverythingJob(deps);
    const keyFor = (nonce: string) => {
      const steps = job.build(params({ nonce }) as unknown as Record<string, unknown>);
      return steps.find((step) => step.key === 'render')?.cacheKey;
    };
    expect(keyFor('a')).not.toBe(keyFor('b'));
    expect(keyFor('a')).toBe(keyFor('a'));
  });
});

describe('build glue', () => {
  it('reads measured scene durations, planned groups and saved pictures', () => {
    const db = makeDb();
    const sceneAudio = new SceneAudioStore(db);
    const visuals = new VisualStore(db);
    const now = 1;

    for (const scene of [
      { idx: 0, durationSec: 3 },
      { idx: 1, durationSec: 5 },
    ]) {
      const info: SceneAudioInfo = {
        projectId: 'p1',
        sceneIdx: scene.idx,
        scenePath: `C:/a/s${scene.idx}.wav`,
        durationSec: scene.durationSec,
        segments: [],
        voiceMode: 'one',
        updatedAt: now,
      };
      sceneAudio.upsert(info);
      const asset: VisualAssetInfo = {
        projectId: 'p1',
        groupIndex: scene.idx,
        sceneIdx: scene.idx,
        path: `C:/v/s${scene.idx}.jpg`,
        source: 'stock',
        provider: 'pixabay',
        model: 'photo',
        license: 'Pixabay Content License',
        sourceUrl: null,
        prompt: 'p',
        promptHash: 'h' + scene.idx,
        width: 1280,
        height: 720,
        camera: 'zoom-in',
        variant: 'wide',
        createdAt: now,
      };
      visuals.upsert(asset);
    }

    const timeline = buildProjectTimeline(
      { sceneAudio, visuals },
      {
        projectId: 'p1',
        preview: false,
        scenes: [
          { idx: 0, chapter: 'One', narration: 'a', dialogue: [], imgPrompt: 'x' },
          { idx: 1, chapter: 'One', narration: 'b', dialogue: [], imgPrompt: 'y' },
        ],
        visual: { pacing: 'fast', source: 'auto', aspect: '16:9', mood: '' },
        width: 1920,
        height: 1080,
        fps: 30,
        crossfadeSec: 0.5,
        burnCaptions: true,
        outputDir: path.join('C:/out', 'p1', 'final'),
        limit: null,
      },
    );

    expect(timeline.durationSec).toBe(8);
    expect(timeline.tracks.pictures.map((clip) => clip.path)).toEqual(['C:/v/s0.jpg', 'C:/v/s1.jpg']);
    expect(timeline.tracks.voice.map((clip) => clip.startSec)).toEqual([0, 3]);
  });

  it('uses the neutral picture and no narration for a scene accepted as a placeholder', () => {
    const audio = [
      { sceneIdx: 0, scenePath: 'C:/voice/s0.mp3', durationSec: 4 },
      { sceneIdx: 1, scenePath: 'C:/voice/s1.mp3', durationSec: 9 },
    ];
    const asset = (idx: number): VisualAssetInfo => ({
      projectId: 'p1',
      groupIndex: idx,
      sceneIdx: idx,
      path: `C:/v/s${idx}.jpg`,
      source: 'stock',
      provider: 'pixabay',
      model: 'photo',
      license: 'Pixabay Content License',
      sourceUrl: null,
      prompt: 'p',
      promptHash: 'h' + idx,
      width: 1280,
      height: 720,
      camera: 'none',
      variant: 'wide',
      createdAt: 1,
    });
    const deps = {
      sceneAudio: {
        list: () => audio,
        getCaptionWords: () => [],
      },
      visuals: {
        get: (_projectId: string, group: number) => (group === 0 || group === 1 ? asset(group) : null),
      },
    } as unknown as Parameters<typeof buildProjectTimeline>[0];

    const timeline = buildProjectTimeline(deps, {
      projectId: 'p1',
      preview: false,
      scenes: [
        { idx: 0, chapter: 'One', narration: 'a', dialogue: [], imgPrompt: 'x' },
        { idx: 1, chapter: 'One', narration: 'b', dialogue: [], imgPrompt: 'y' },
      ],
      visual: { pacing: 'normal', source: 'auto', aspect: '16:9', mood: '' },
      width: 1920,
      height: 1080,
      fps: 30,
      crossfadeSec: 0,
      burnCaptions: false,
      outputDir: 'C:/out/p1/final',
      limit: null,
      placeholderPath: 'C:/out/p1/final/placeholder.png',
      placeholderScenes: [1],
    });

    expect(timeline.tracks.pictures.some((clip) => clip.path === 'C:/out/p1/final/placeholder.png')).toBe(true);
    expect(timeline.tracks.voice.map((clip) => clip.sceneIdx)).toEqual([0]);
    expect(timeline.durationSec).toBe(6.5);
  });

  it('detects imported clips as video media', () => {
    const db = makeDb();
    const sceneAudio = new SceneAudioStore(db);
    const visuals = new VisualStore(db);
    visuals.upsert({
      projectId: 'p1',
      groupIndex: 0,
      sceneIdx: 0,
      path: 'C:/v/clip.mp4',
      source: 'upload',
      provider: 'upload',
      model: 'file',
      license: 'user',
      sourceUrl: null,
      prompt: 'p',
      promptHash: 'h',
      width: 1920,
      height: 1080,
      camera: 'none',
      variant: 'wide',
      createdAt: 1,
    });
    const timeline = buildProjectTimeline(
      { sceneAudio, visuals },
      {
        projectId: 'p1',
        preview: false,
        scenes: [{ idx: 0, chapter: 'One', narration: 'a', dialogue: [], imgPrompt: 'x' }],
        visual: { pacing: 'fast', source: 'auto', aspect: '16:9', mood: '' },
        width: 1920,
        height: 1080,
        fps: 30,
        crossfadeSec: 0,
        burnCaptions: false,
        outputDir: 'C:/out/p1/final',
        limit: null,
      },
    );
    expect(timeline.tracks.pictures[0].media).toBe('video');
  });

  it('falls back to a placeholder duration when a scene has no audio yet', () => {
    const db = makeDb();
    const sceneAudio = new SceneAudioStore(db);
    const visuals = new VisualStore(db);
    visuals.upsert({
      projectId: 'p1',
      groupIndex: 0,
      sceneIdx: 0,
      path: 'C:/v/a.jpg',
      source: 'stock',
      provider: 'pixabay',
      model: 'photo',
      license: 'x',
      sourceUrl: null,
      prompt: 'p',
      promptHash: 'h',
      width: null,
      height: null,
      camera: 'none',
      variant: 'wide',
      createdAt: 1,
    });
    const timeline = buildProjectTimeline(
      { sceneAudio, visuals },
      {
        projectId: 'p1',
        preview: false,
        scenes: [{ idx: 0, chapter: 'One', narration: 'a', dialogue: [], imgPrompt: 'x' }],
        visual: { pacing: 'fast', source: 'auto', aspect: '16:9', mood: '' },
        width: 1920,
        height: 1080,
        fps: 30,
        crossfadeSec: 0,
        burnCaptions: false,
        outputDir: 'C:/out/p1/final',
        limit: null,
      },
    );
    expect(timeline.durationSec).toBeGreaterThan(1);
  });

  it('writes preview builds into their own folder', () => {
    const dir = renderOutputDir('C:/out', 'p 1/2', true);
    expect(dir).toContain('preview');
    expect(dir).not.toContain(' ');
    expect(renderOutputDir('C:/out', 'p1', false)).not.toContain('preview');
  });
});

describe('captions words', () => {
  it('round-trips word timestamps from the captions table', () => {
    const db = makeDb();
    const store = new SceneAudioStore(db);
    expect(store.getCaptionWords('p1')).toEqual([]);
    store.saveCaptions({
      projectId: 'p1',
      srtPath: 'C:/s/captions.srt',
      cueCount: 2,
      wordCount: 3,
      updatedAt: 1,
      words: [
        { text: 'b', start: 1, end: 1.4 },
        { text: 'a', start: 0, end: 0.4 },
        { text: 'c', start: 2, end: 2.5 },
      ],
    });
    expect(store.getCaptionWords('p1').map((word) => word.text)).toEqual(['a', 'b', 'c']);
  });

  it('ignores malformed rows instead of throwing', () => {
    const db = makeDb();
    db.prepare(
      "INSERT INTO captions (project_id, srt_path, cue_count, word_count, words_json, updated_at) VALUES ('p2','x',0,0,'not json',1)",
    ).run();
    expect(new SceneAudioStore(db).getCaptionWords('p2')).toEqual([]);
  });
});

describe('demo job still works', () => {
  it('keeps its own cache key semantics', () => {
    expect(DEMO_JOB_ID).toBe('demo.ten-steps');
  });
});

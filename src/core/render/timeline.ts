// Builds the declarative timeline from what the jobs have already produced:
// measured scene audio, one picture per planned group, captions and music.
// Pure: the UI never sees FFmpeg concepts, and the compiler gets exact
// content durations so crossfades cannot drift.
import path from 'node:path';
import type { CameraMove } from '../../shared/visuals';
import type { AudioClip, CaptionWord, PictureClip, Timeline, TimelineLook, TimelineMix } from '../../shared/timeline';

export interface TimelineScene {
  idx: number;
  /** Measured narration length for this scene. */
  durationSec: number;
}

export interface TimelineGroup {
  /** Anchor scene (the first one this picture covers). */
  sceneIdx: number;
  /** Every scene index this picture covers. */
  scenes: number[];
  path: string;
  media: 'still' | 'video';
  camera: CameraMove;
}

export interface BuildTimelineInput {
  projectId: string;
  width: number;
  height: number;
  fps: number;
  aspect: '16:9' | '9:16';
  crossfadeSec: number;
  burnCaptions: boolean;
  outputDir: string;
  scenes: TimelineScene[];
  groups: TimelineGroup[];
  voice: { sceneIdx: number; path: string; durationSec: number }[];
  /** One or more music beds, each with its own start. */
  music?:
    | {
        path: string;
        gainDb: number;
        startSec?: number;
        durationSec?: number;
        fadeInSec?: number;
        fadeOutSec?: number;
        loop?: boolean;
      }[]
    | null;
  sfx?: { path: string; startSec: number; durationSec: number; gainDb: number; fadeOutSec?: number }[];
  words?: CaptionWord[];
  /** Resolved look; when absent no grade, effects, watermark or styled captions. */
  look?: TimelineLook | null;
  /** Ducking and loudness; defaults match the old fixed behaviour. */
  mix?: TimelineMix | null;
  /** Keep only the first N scenes (a preview build). */
  limit?: number | null;
}

/** How many scenes "Preview first" renders. */
export { PREVIEW_SCENES } from '../../shared/timeline';

/** Shortest a scene may be in the timeline. */
const MIN_SCENE_SEC = 0.6;

export const OUTPUT_SIZES: Record<
  '16:9' | '9:16',
  { width: number; height: number; previewWidth: number; previewHeight: number }
> = {
  '16:9': { width: 1920, height: 1080, previewWidth: 960, previewHeight: 540 },
  '9:16': { width: 1080, height: 1920, previewWidth: 540, previewHeight: 960 },
};

/** Even pixel dimensions: H.264 rejects odd sizes. */
function even(value: number): number {
  return Math.max(2, Math.round(value / 2) * 2);
}

/** Final or preview output size for an aspect. */
export function outputSize(aspect: '16:9' | '9:16', preview: boolean): { width: number; height: number } {
  const size = OUTPUT_SIZES[aspect];
  return preview
    ? { width: even(size.previewWidth), height: even(size.previewHeight) }
    : { width: even(size.width), height: even(size.height) };
}

function round(value: number, digits = 3): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function buildTimeline(input: BuildTimelineInput): Timeline {
  const all = [...input.scenes].sort((a, b) => a.idx - b.idx);
  const ordered = input.limit && input.limit > 0 ? all.slice(0, input.limit) : all;
  if (ordered.length === 0) throw new Error('There are no scenes to build yet.');

  // Durations drive everything else: picture slots, audio placement, captions.
  const durations = new Map<number, number>();
  const sceneStart = new Map<number, number>();
  let cursor = 0;
  for (const scene of ordered) {
    const duration = Math.max(MIN_SCENE_SEC, round(scene.durationSec));
    sceneStart.set(scene.idx, cursor);
    durations.set(scene.idx, duration);
    cursor += duration;
  }
  const durationSec = round(cursor);

  // sceneIdx -> planned picture. Every scene should map, but a missing picture
  // (e.g. one failed download) must not leave a hole in the video.
  const groupOfScene = new Map<number, TimelineGroup>();
  for (const group of input.groups) {
    for (const idx of group.scenes) groupOfScene.set(idx, group);
  }
  const fallbackFor = (position: number): TimelineGroup | null => {
    for (let i = position; i >= 0; i--) {
      const group = groupOfScene.get(ordered[i].idx);
      if (group) return group;
    }
    for (let i = position + 1; i < ordered.length; i++) {
      const group = groupOfScene.get(ordered[i].idx);
      if (group) return group;
    }
    return null;
  };

  interface Segment {
    group: TimelineGroup;
    startSec: number;
    durationSec: number;
  }
  const segments: Segment[] = [];
  let segmentStart = 0;
  for (let position = 0; position < ordered.length; position++) {
    const scene = ordered[position];
    const duration = durations.get(scene.idx) ?? MIN_SCENE_SEC;
    const group = groupOfScene.get(scene.idx) ?? fallbackFor(position);
    if (group) {
      const last = segments[segments.length - 1];
      if (last && last.group === group) last.durationSec = round(last.durationSec + duration);
      else segments.push({ group, startSec: segmentStart, durationSec: duration });
    }
    segmentStart += duration;
  }
  if (segments.length === 0) {
    throw new Error('No scene pictures yet: fill the pictures before building the video.');
  }

  // A crossfade overlaps two clips, so each clip is extended by the fade it
  // receives and starts that much earlier; the xfade offsets then line up.
  const wanted = Math.max(0, input.crossfadeSec);
  const pictures: PictureClip[] = segments.map((segment, index) => {
    const previous = segments[index - 1];
    const fade = index === 0 ? 0 : round(Math.min(wanted, segment.durationSec / 2, (previous?.durationSec ?? 0) / 2));
    return {
      sceneIdx: segment.group.sceneIdx,
      path: segment.group.path,
      media: segment.group.media,
      startSec: round(Math.max(0, segment.startSec - fade)),
      durationSec: round(segment.durationSec + fade),
      camera: segment.group.camera,
      transitionSec: fade,
    };
  });

  const voice: AudioClip[] = input.voice
    .filter((clip) => clip.path && sceneStart.has(clip.sceneIdx))
    .map((clip) => ({
      sceneIdx: clip.sceneIdx,
      path: clip.path,
      startSec: sceneStart.get(clip.sceneIdx) ?? 0,
      durationSec: Math.max(0.1, round(clip.durationSec)),
      gainDb: 0,
      loop: false,
    }));

  const music: AudioClip[] = (input.music ?? [])
    .filter((bed) => Boolean(bed.path))
    .map((bed) => {
      const start = Math.max(0, round(bed.startSec ?? 0));
      const length =
        bed.durationSec && bed.durationSec > 0
          ? Math.min(round(bed.durationSec), durationSec - start)
          : durationSec - start;
      const clip = Math.max(0.2, length);
      // A fade can never be longer than half the clip, or the two fades overlap.
      const fadeCap = clip / 2;
      return {
        sceneIdx: null,
        path: bed.path,
        startSec: start,
        durationSec: clip,
        gainDb: bed.gainDb,
        loop: bed.loop !== false,
        fadeInSec: Math.max(0, Math.min(round(bed.fadeInSec ?? 0), fadeCap)),
        fadeOutSec: Math.max(0, Math.min(round(bed.fadeOutSec ?? 0), fadeCap)),
      };
    })
    .filter((clip) => clip.startSec < durationSec);

  const sfx: AudioClip[] = (input.sfx ?? [])
    .filter((clip) => clip.path && clip.startSec < durationSec)
    .map((clip) => {
      const length = Math.max(0.05, Math.min(clip.durationSec, durationSec - clip.startSec));
      return {
        sceneIdx: null,
        path: clip.path,
        startSec: clip.startSec,
        durationSec: length,
        gainDb: clip.gainDb,
        loop: false,
        fadeOutSec: Math.max(0, Math.min(round(clip.fadeOutSec ?? 0), length)),
      };
    });

  // Words are absolute; a preview build keeps only the part that is rendered.
  const captions = (input.words ?? [])
    .filter((word) => word.start < durationSec)
    .map((word) => ({ text: word.text, start: word.start, end: Math.min(word.end, durationSec) }));

  return {
    version: 1,
    projectId: input.projectId,
    width: input.width,
    height: input.height,
    fps: input.fps,
    aspect: input.aspect,
    durationSec,
    crossfadeSec: wanted,
    output: {
      mp4Path: path.join(input.outputDir, 'video.mp4'),
      srtPath: path.join(input.outputDir, 'captions.srt'),
      assPath: path.join(input.outputDir, 'captions.ass'),
      burnCaptions: input.burnCaptions,
    },
    ...(input.look ? { look: input.look } : {}),
    ...(input.mix ? { mix: input.mix } : {}),
    tracks: { pictures, voice, music, sfx, captions },
  };
}

// Declarative render timeline. The renderer compiles this into one FFmpeg
// command; nothing about FFmpeg leaks into the UI.
import type { CameraMove } from './visuals';
import type { CaptionLook, GradeKnobs, LookEffects, WatermarkLook } from './look';

export type TrackKind = 'pictures' | 'voice' | 'music' | 'sfx' | 'captions';

/** How many scenes a preview build renders. */
export const PREVIEW_SCENES = 3;

export interface PictureClip {
  sceneIdx: number;
  path: string;
  /** still = one image held for the duration; video = a clip trimmed to it. */
  media: 'still' | 'video';
  startSec: number;
  durationSec: number;
  camera: CameraMove;
  /** Crossfade into this clip from the previous one. */
  transitionSec: number;
}

export interface AudioClip {
  sceneIdx: number | null;
  path: string;
  startSec: number;
  durationSec: number;
  gainDb: number;
  /** Loop the file to cover duration (music beds). */
  loop: boolean;
  /** Fade in/out at the clip edges, in seconds. */
  fadeInSec?: number;
  fadeOutSec?: number;
}

export interface CaptionWord {
  text: string;
  start: number;
  end: number;
}

export interface Timeline {
  version: 1;
  projectId: string;
  width: number;
  height: number;
  fps: number;
  aspect: '16:9' | '9:16';
  durationSec: number;
  crossfadeSec: number;
  output: { mp4Path: string; srtPath: string; assPath: string; burnCaptions: boolean };
  /** Everything the Look tab chose, already resolved to concrete values. */
  look?: TimelineLook;
  /** How the music bus is mixed under the voice when the plan asked for it. */
  mix?: TimelineMix;
  tracks: {
    pictures: PictureClip[];
    voice: AudioClip[];
    music: AudioClip[];
    sfx: AudioClip[];
    captions: CaptionWord[];
  };
}

/** Ducking and loudness for the final mix. */
export interface TimelineMix {
  duckUnderVoice: boolean;
  /** 0-100; scales the sidechain compressor's depth. */
  duckStrength: number;
  /** Target integrated loudness in LUFS. */
  loudnessTargetLufs: number;
}

/** The look, resolved: no modes, no references, only values the compiler can use. */
export interface TimelineLook {
  grade: GradeKnobs;
  effects: LookEffects;
  captions: CaptionLook;
  /** Null when the watermark is off or has nothing to draw. */
  watermark: WatermarkLook | null;
  /** Absolute logo path when `watermark.kind` is 'logo'. */
  logoPath: string | null;
  /** Font file for burned captions (libass `fontsdir` is derived from it). */
  captionFontFile: string | null;
  /** Font file for a text watermark (drawtext needs a real file). */
  watermarkFontFile: string | null;
}

export interface RenderProgress {
  fraction: number;
  seconds: number;
  message: string;
  etaSec: number | null;
}

export interface RenderResult {
  mp4Path: string;
  srtPath: string;
  durationSec: number;
  wallSec: number;
  encoder: string;
  command: string;
}

/** One scene as the renderer wants it rendered. */
export interface RenderSceneInput {
  idx: number;
  chapter: string;
  narration: string;
  dialogue: { speaker: string; text: string }[];
  imgPrompt: string;
  characterNames?: string[];
  placeName?: string | null;
}

/** What the UI sends to start "Build everything". */
export interface RenderBuildInput {
  projectId: string;
  preview: boolean;
  /** Preview first / full / rebuild only changed. */
  mode?: import('./build').BuildMode;
  scenes: RenderSceneInput[];
  /** Picture plan settings (pacing/source/aspect/mood). */
  visual: {
    pacing: 'fast' | 'normal' | 'calm';
    source: 'auto' | 'stock' | 'ai';
    aspect: '16:9' | '9:16' | '1:1';
    mood: string;
  };
  /** Look tab state; when absent the saved settings are used. */
  look?: import('./look').LookSettings | null;
  /** A saved "My style" whose prompt language and reference images apply. */
  myStyleId?: string | null;
  crossfadeSec?: number;
  burnCaptions?: boolean;
  /** Per-build overrides on top of Settings > Rendering. */
  output?: import('./build').BuildOutputOverride;
  /** Stop once actual spend crosses this; null/0 means no cap. */
  spendingCapUsd?: number | null;
  /** Re-record these scenes (their caches are bypassed). */
  forceScenes?: number[];
  /** Scenes the user accepted as placeholders. */
  placeholders?: number[];
  /** The range the pre-flight panel showed, carried into the history row. */
  estimate?: { lowUsd: number; highUsd: number };
  /** Overrides; normally the main process fills these from settings. */
  width?: number;
  height?: number;
  fps?: number;
}

/** What the UI needs to know before offering "Build everything". */
export interface RenderProbe {
  /** False when no usable FFmpeg was found; `error` then explains how to fix it. */
  available: boolean;
  ffmpegPath: string | null;
  version: string | null;
  /** Encoder that will be used, e.g. h264_nvenc or libx264. */
  encoder: string | null;
  hardware: boolean;
  error: string | null;
}

/** A finished render, as shown in the build panel. */
export interface RenderSummary {
  id: string;
  projectId: string;
  mp4Path: string;
  srtPath: string;
  durationSec: number;
  encoder: string;
  preview: boolean;
  createdAt: number;
  /** Build mode; older rows report "full". */
  mode?: import('./build').BuildMode;
  fileSizeBytes?: number;
  actualUsd?: number;
  estimateLowUsd?: number;
  estimateHighUsd?: number;
  failedScenes?: number[];
}

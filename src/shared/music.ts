// Music and sound effects: the local library, the per-chapter plan, and the
// cloud estimate. The renderer sees only these shapes — no FFmpeg, no provider.
export type MusicMood = 'calm' | 'kids' | 'story' | 'horror' | 'epic' | 'fun' | 'sad' | 'mysterious';

export const MUSIC_MOODS: readonly MusicMood[] = ['calm', 'kids', 'story', 'horror', 'epic', 'fun', 'sad', 'mysterious'];

export type AudioAssetKind = 'music' | 'sfx';

/** Licence terms travel with every file so the UI can always show them. */
export interface LicenseInfo {
  name: string;
  /** Licence text, e.g. https://creativecommons.org/publicdomain/zero/1.0/ */
  url: string;
  /** Required credit line; empty when attribution is not required. */
  attribution: string;
  requiresAttribution: boolean;
}

/** One track or effect the app can place. */
export interface LibraryTrack {
  id: string;
  title: string;
  kind: AudioAssetKind;
  /** File name inside a music folder. */
  file: string;
  /** Absolute path when the file exists, otherwise null. */
  path: string | null;
  available: boolean;
  /** Which scene moods this fits. */
  moods: MusicMood[];
  /** Free-form tags used to match scene text (sfx) or extra hints (music). */
  tags: string[];
  durationSec: number;
  license: LicenseInfo | null;
  sourceUrl: string | null;
  /** A user file found without a sidecar licence: usable only when picked by hand. */
  unverified: boolean;
  /** True for the generated starter library that ships with the app logic. */
  generated: boolean;
}

export interface MusicSettings {
  musicEnabled: boolean;
  /** library = local files, cloud = a paid provider. */
  source: 'my_files' | 'library' | 'local_ai' | 'cloud';
  /** auto derives the mood per chapter from the script text. */
  mood: MusicMood | 'auto';
  /** Level of the music bed, in dB (negative is quieter). */
  gainDb: number;
  sfxEnabled: boolean;
  sfxSource: 'library' | 'cloud';
  sfxGainDb: number;
  /** Fade in and out at each needle drop, in seconds. */
  fadeSec: number;
  fadeOutSec?: number;
  loopMode?: 'loop' | 'trim';
  duckUnderVoice?: boolean;
  duckStrength?: number;
  /** Target loudness for the final mix, in LUFS. */
  loudnessTargetLufs?: number;
}

export interface MusicChapterPlan {
  chapter: string;
  /** First scene of the chapter; music changes exactly at this scene boundary. */
  sceneIdx: number;
  scenes: number[];
  mood: MusicMood;
  trackId: string | null;
  title: string;
  /** Why this mood/track was chosen, shown in the panel. */
  reason: string;
  source?: 'my_files' | 'library' | 'local_ai' | 'cloud';
  volumeDb?: number;
  fadeInSec?: number;
  fadeOutSec?: number;
  loopMode?: 'loop' | 'trim';
  duckUnderVoice?: boolean;
  duckStrength?: number;
  licenseNote?: string;
}

export interface SfxPlacement {
  sceneIdx: number;
  /** The word(s) in the scene text that triggered the effect. */
  trigger: string;
  trackId: string | null;
  title: string;
  enabled?: boolean;
  gainDb?: number;
  offsetSec?: number;
  source?: 'library' | 'cloud';
}

/** The stored plan: duration-independent picks, so edits do not invalidate it. */
export interface MusicPlan {
  version: 1;
  projectId: string;
  settings: MusicSettings;
  chapters: MusicChapterPlan[];
  sfx: SfxPlacement[];
  warnings: string[];
}

/** One audio placement with absolute times, ready for the timeline. */
export interface MusicCue {
  kind: AudioAssetKind;
  path: string;
  title: string;
  chapter: string | null;
  sceneIdx: number | null;
  startSec: number;
  durationSec: number;
  gainDb: number;
  loop: boolean;
  fadeInSec: number;
  fadeOutSec: number;
  license: LicenseInfo | null;
  provider: string;
}

export interface MusicLibraryView {
  tracks: LibraryTrack[];
  /** Folders searched for audio files (shown as a hint). */
  roots: string[];
}

export interface MusicEstimate {
  musicSeconds: number;
  sfxCount: number;
  amount: number;
  low?: number;
  high?: number;
  currency: string;
  provider: string | null;
  model: string | null;
  available: boolean;
  note: string;
}

/** One music bed, anchored to the scene where its chapter starts. */
export interface MusicBedCue {
  /** Null means "from the very start of the video". */
  sceneIdx: number | null;
  path: string;
  gainDb: number;
  fadeInSec?: number;
  fadeOutSec?: number;
  /** False trims a short file instead of looping it to cover the chapter. */
  loop?: boolean;
}


/** One effect, anchored to a scene and offset inside it. */
export interface SfxCue {
  sceneIdx: number;
  path: string;
  gainDb: number;
  durationSec: number;
  /** Offset inside the scene; defaults to the scene start. */
  offsetSec?: number;
  fadeOutSec?: number;
}


/** A plan resolved to files, still anchored to scenes rather than to seconds. */
export interface MusicCuePlan {
  beds: MusicBedCue[];
  sfx: SfxCue[];
  /** Ducking / loudness the plan asked for; absent means the renderer defaults. */
  mix?: { duckUnderVoice: boolean; duckStrength: number; loudnessTargetLufs: number };
}


/** A scene as the music planner sees it (text + measured duration). */
export interface MusicSceneInput {
  idx: number;
  chapter: string;
  narration: string;
  dialogue: { speaker: string; text: string }[];
  /** Measured narration length; 0 falls back to a short placeholder. */
  durationSec: number;
}

export interface MusicPlanInput {
  /** Explicitly requested audio generation. Ordinary planning is read-only. */
  generateAudio?: boolean;
  projectId: string;
  settings: MusicSettings;
  scenes: MusicSceneInput[];
  /** Per-chapter manual track choice. Null is explicit silence, omission is automatic. */
  overrides?: Record<number, string | null>;
}

export interface MusicPlanView {
  plan: MusicPlan;
  estimate: MusicEstimate;
  library: MusicLibraryView;
  chapters: { chapter: string; sceneIdx: number; scenes: number[]; mood: MusicMood; text: string }[];
  /** True when a cloud provider with a key can be used right now. */
  cloudReady: boolean;
}

export interface MusicImportResult {
  ok: boolean;
  /** Library track id once the file is in the library folder. */
  trackId?: string;
  title?: string;
  /** Why the file was rejected (wrong type, too large, not copied). */
  error?: string;
}

/** A rendered 30-second audio mix of the plan, for the panel's preview button. */
export interface MusicMixPreview {
  ok: boolean;
  /** `data:` URL the renderer can play, or null when the mix could not be made. */
  audioDataUrl: string | null;
  durationSec: number;
  error?: string;
}

export interface MusicApi {
  /** Plan without saving: chapter moods, needle drops, effects, cost. */
  plan(input: MusicPlanInput): Promise<MusicPlanView>;
  /** The plan last saved for a project, if any. */
  state(projectId: string): Promise<MusicPlanView | null>;
  /** Persist a plan so the build places exactly what the panel shows. */
  save(plan: MusicPlan): Promise<{ ok: boolean; error?: string }>;
  /** Remove the saved plan (the build then runs without music). */
  clear(projectId: string): Promise<{ ok: boolean }>;
  /** The on-disk library on its own, for the panel's track list. */
  library(): Promise<MusicLibraryView>;
  /** Pick an audio file and copy it into the library folder. */
  importFile(input: { projectId: string; kind?: AudioAssetKind; licenceNote?: string }): Promise<MusicImportResult>;
  /** Render a short audio-only mix (fades, ducking, loudness) of the saved plan. */
  previewMix(input: { projectId: string; seconds?: number; plan?: MusicPlan; scenes?: MusicSceneInput[]; chapterIndex?: number }): Promise<MusicMixPreview>;
}





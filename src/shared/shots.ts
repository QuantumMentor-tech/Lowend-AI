// Cinematography for each scene: shot size, angle, lens, light and motion.
// The Auto Director fills these from the scene text; a hand-set shot is never
// overwritten. Pure types, shared by main, worker, preload and the renderer.
export const SHOT_SIZES = ['extreme-wide', 'wide', 'medium', 'close-up', 'extreme-close-up'] as const;
export type ShotSize = (typeof SHOT_SIZES)[number];

export const SHOT_ANGLES = ['eye-level', 'low', 'high', 'dutch', 'overhead'] as const;
export type ShotAngle = (typeof SHOT_ANGLES)[number];

export const SHOT_LENSES = ['14mm', '24mm', '35mm', '50mm', '85mm', '135mm'] as const;
export type ShotLens = (typeof SHOT_LENSES)[number];

export const SHOT_LIGHTS = [
  'natural',
  'golden-hour',
  'blue-hour',
  'hard',
  'soft',
  'low-key',
  'high-key',
  'practical',
] as const;
export type ShotLight = (typeof SHOT_LIGHTS)[number];

export const SHOT_MOTIONS = ['static', 'push-in', 'pull-out', 'pan-left', 'pan-right', 'crane-up', 'handheld'] as const;
export type ShotMotion = (typeof SHOT_MOTIONS)[number];

/** Where a shot came from. `manual` is a lock: the director must not touch it. */
export type ShotSource = 'auto' | 'manual' | 'preset' | 'model';

export interface SceneShot {
  sceneIdx: number;
  size: ShotSize;
  angle: ShotAngle;
  lens: ShotLens;
  light: ShotLight;
  motion: ShotMotion;
  source: ShotSource;
  /** Why this shot was chosen (director note, preset name, or the user's own note). */
  reason: string;
  updatedAt: number;
}

/** A shot without the scene-specific fields, as a preset or a model answer. */
export type ShotValues = Pick<SceneShot, 'size' | 'angle' | 'lens' | 'light' | 'motion'>;

export const SHOT_PRESET_IDS = ['epic-wide', 'drama-close-up', 'documentary-35mm'] as const;
export type ShotPresetId = (typeof SHOT_PRESET_IDS)[number];

export interface ShotPresetInfo {
  id: ShotPresetId;
  labelKey: string;
  ledeKey: string;
  values: ShotValues;
  /** Language appended to the picture prompt so the still matches the shot. */
  promptLanguage: string;
}

export interface ShotsSnapshot {
  projectId: string;
  shots: SceneShot[];
  manualCount: number;
  autoCount: number;
  /** True when an LLM with a key can run the Auto Director right now. */
  aiReady: boolean;
}

export interface ShotSetInput {
  projectId: string;
  sceneIdx: number;
  values: ShotValues;
  /** Overwrite a hand-set shot (the user explicitly changed it). */
  force?: boolean;
}

export interface ShotPresetApplyInput {
  projectId: string;
  sceneIdx: number;
  presetId: ShotPresetId;
  force?: boolean;
}

export interface DirectorSceneInput {
  idx: number;
  chapter: string;
  narration: string;
  dialogue: { speaker: string; text: string }[];
  imgPrompt: string;
  /** Measured or estimated duration, so a slow scene can get a longer lens. */
  durationSec?: number;
}

export interface DirectorInput {
  projectId: string;
  scenes: DirectorSceneInput[];
  /** Free-text direction for the whole video ("tense folk horror"). */
  style?: string;
}

export interface DirectorResult {
  shots: SceneShot[];
  /** Scenes the director skipped because they were hand-set or unrecognised. */
  skipped: number[];
  call: {
    offeringId: string;
    provider: string;
    model: string;
    attempts: number;
    durationMs: number;
    cost: { estimated: number; actual: number; currency: string };
  };
}

export interface ShotsApi {
  snapshot(projectId: string): Promise<ShotsSnapshot>;
  /** Hand-set one scene's shot. This becomes a lock against the director. */
  set(input: ShotSetInput): Promise<{ ok: boolean; shots?: SceneShot[]; error?: string }>;
  /** Apply a Shot Builder preset to one scene (also a lock). */
  applyPreset(input: ShotPresetApplyInput): Promise<{ ok: boolean; shots?: SceneShot[]; error?: string }>;
  /** Remove the lock for one scene (or every scene when `sceneIdx` is omitted). */
  clear(input: { projectId: string; sceneIdx?: number }): Promise<{ ok: boolean; shots?: SceneShot[] }>;
  /** Run the Auto Director over the scenes; hand-set shots stay untouched. */
  direct(
    input: DirectorInput,
  ): Promise<{ ok: true; value: DirectorResult } | { ok: false; error: { code: string; message: string } }>;
}

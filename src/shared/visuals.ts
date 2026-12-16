// Visual planning types shared by the main process and the renderer.
export type VisualSource = 'auto' | 'stock' | 'ai';
export type Pacing = 'fast' | 'normal' | 'calm';
export type CameraMove = 'none' | 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right' | 'drift-up' | 'drift-down';
export type PictureVariant = 'wide' | 'close' | 'pan';

export interface VisualSettings {
  pacing: Pacing;
  source: VisualSource;
  aspect: '16:9' | '9:16' | '1:1';
  /** Free-text mood hint ("calm", "tense"): drives the camera move. */
  mood: string;
}

export interface VisualSceneInput {
  idx: number;
  chapter: string;
  narration: string;
  imgPrompt: string;
  /** Optional per-scene mood; falls back to the project mood. */
  mood?: string;
  /** Cast names mentioned in this scene (auto tags). */
  characterNames?: string[];
  /** Place name for this scene (auto tag). */
  placeName?: string | null;
}

export interface GroupedScene {
  idx: number;
  variant: PictureVariant;
  camera: CameraMove;
}

export interface PictureGroup {
  index: number;
  scenes: GroupedScene[];
  /** Prompt used for the one picture that covers this group. */
  prompt: string;
  /** True when the group starts at a scene that has its own [IMG:]. */
  ownPrompt: boolean;
}

export interface VisualPlan {
  groups: PictureGroup[];
  pictureCount: number;
  /** Every scene index → the picture that covers it. Never missing. */
  sceneMap: Record<number, { group: number; variant: PictureVariant; camera: CameraMove }>;
}

export interface VisualAssetInfo {
  projectId: string;
  groupIndex: number;
  sceneIdx: number;
  path: string;
  source: 'stock' | 'ai' | 'upload';
  provider: string;
  model: string;
  license: string;
  sourceUrl: string | null;
  prompt: string;
  promptHash: string;
  width: number | null;
  height: number | null;
  camera: CameraMove;
  variant: PictureVariant;
  createdAt: number;
  /** Non-fatal notes, e.g. "model has no reference support: text-only". */
  warnings?: string[];
}

export interface VisualEstimate {
  pictureCount: number;
  stockPictures: number;
  aiPictures: number;
  amount: number;
  low?: number;
  high?: number;
  currency: string;
  provider: string | null;
  model: string | null;
  note: string;
}

export interface VisualsSnapshot {
  settings: VisualSettings;
  plan: VisualPlan;
  assets: VisualAssetInfo[];
  estimate: VisualEstimate;
  stockReady: boolean;
  aiReady: boolean;
}

export interface VisualControls {
  projectId: string;
  scenes: VisualSceneInput[];
  settings: VisualSettings;
}

/** Negative slots are reserved for clip overrides. Still group indices start at zero. */
export function sceneClipSlot(sceneIdx: number): number {
  return -1 - sceneIdx;
}

export interface SceneClipInput extends VisualControls {
  sceneIdx: number;
  seconds: number;
  pickReferences?: boolean;
}

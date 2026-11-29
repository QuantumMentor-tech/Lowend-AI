// Per-scene overrides and the build lock. An override changes one scene without
// touching the script: a different picture provider, a different voice, or a
// hand-set duration. Edits made while a build is running are queued, never
// written into the snapshot the running job already took.
export interface SceneVoiceOverride {
  provider: string;
  voice: string;
  speed?: number;
}

export interface SceneImageOverride {
  /** Image provider id, e.g. "fal". Empty means "whatever is configured". */
  provider?: string;
  /** Model id inside that provider, e.g. "fal-ai/flux/dev". */
  model?: string;
}

export interface SceneOverride {
  image?: SceneImageOverride | null;
  voice?: SceneVoiceOverride | null;
  /** Hand-set scene length. The render uses it instead of the measured audio. */
  durationSec?: number | null;
}

/** Keyed by scene index as a string, so it survives JSON round trips. */
export type SceneOverrideMap = Record<string, SceneOverride>;

export const MIN_SCENE_OVERRIDE_SEC = 0.6;
export const MAX_SCENE_OVERRIDE_SEC = 600;

export interface SceneEditSnapshot {
  projectId: string;
  overrides: SceneOverrideMap;
  lock: ProjectLock;
}

/** Which long-running job (if any) currently owns a project. */
export interface ProjectLock {
  locked: boolean;
  jobId: string | null;
  kind: string | null;
  /** Set when a job is paused: a paused build still holds its snapshot. */
  paused: boolean;
}

/** One edit waiting for the running build to finish. */
export interface QueuedEdit {
  id: string;
  projectId: string;
  createdAt: number;
  /** Human label shown in the queue banner. */
  label: string;
  run(): Promise<void>;
}

export interface SceneEditApi {
  state(projectId: string): Promise<SceneEditSnapshot>;
  setOverride(input: {
    projectId: string;
    sceneIdx: number;
    override: SceneOverride;
  }): Promise<{ ok: boolean; queued?: boolean; snapshot?: SceneEditSnapshot; error?: string }>;
  clearOverride(input: {
    projectId: string;
    sceneIdx: number;
  }): Promise<{ ok: boolean; queued?: boolean; snapshot?: SceneEditSnapshot }>;
  /** Pending edits for a project while a build holds the lock. */
  queued(projectId: string): Promise<{ projectId: string; edits: { id: string; label: string; createdAt: number }[] }>;
  flush(projectId: string): Promise<{ ok: boolean; applied: number }>;
}

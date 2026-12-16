// Shared types for Consistency Library, Camera Angle Library, and Novel Library.

// ─── 1. Consistency Library ──────────────────────────────────────────────────

export const CONSISTENCY_TYPES = [
  'character',
  'voice',
  'building',
  'place',
  'object',
  'tool',
] as const;

export type ConsistencyEntityType = (typeof CONSISTENCY_TYPES)[number];

export const CONSISTENCY_SCOPES = ['project', 'global'] as const;
export type ConsistencyScope = (typeof CONSISTENCY_SCOPES)[number];

export interface ConsistencyEntity {
  id: string;
  type: ConsistencyEntityType;
  scope: ConsistencyScope;
  projectId: string | null;
  sourceGlobalId: string | null;
  sourceVersion: number | null;
  name: string;
  /** Canonical @tag handle (always starts with "@", lowercase alphanumeric + _/-). */
  tag: string;
  /** Former or alternate @tag handles for rename-safe resolution. */
  aliases: string[];
  prompt: string;
  images: string[];
  sheetPath: string | null;
  /** Character-only: optional link to a Voice entity or inline voice profile. */
  voiceId: string | null;
  voicePrompt: string;
  voiceAudioPath: string | null;
  version: number;
  createdAt: number;
  updatedAt: number;
}

export interface ConsistencyVersion {
  id: string;
  entityId: string;
  version: number;
  snapshot: ConsistencyEntity;
  note: string;
  createdAt: number;
}

export interface ConsistencySaveInput {
  id?: string;
  type: ConsistencyEntityType;
  scope: ConsistencyScope;
  projectId?: string | null;
  name: string;
  tag: string;
  aliases?: string[];
  prompt: string;
  images?: string[];
  sheetPath?: string | null;
  voiceId?: string | null;
  voicePrompt?: string;
  voiceAudioPath?: string | null;
  note?: string;
}

export interface TagCollision {
  handle: string;
  conflictingEntityId: string;
  conflictingName: string;
  conflictingScope: ConsistencyScope;
}

export interface TagLintMatch {
  rawTag: string;
  start: number;
  end: number;
  status: 'resolved' | 'alias' | 'unknown' | 'ambiguous';
  entityId?: string;
  entityName?: string;
  entityType?: ConsistencyEntityType;
  canonicalTag?: string;
  suggestion?: string;
}

export interface TagLintReport {
  matches: TagLintMatch[];
  unknownTags: string[];
  aliasTags: { rawTag: string; canonicalTag: string }[];
  ambiguousTags: string[];
  ok: boolean;
}

export interface ConsistencyExportBundle {
  format: 'lowend-consistency-v1';
  exportedAt: number;
  entities: ConsistencyEntity[];
}

// ─── 2. Camera Angle Library ─────────────────────────────────────────────────

export const CAMERA_STYLES = ['Cinematic', 'Cartoon', 'Anime', 'Donghua'] as const;
export type CameraStyle = (typeof CAMERA_STYLES)[number];

export const CAMERA_SHOT_SIZES = [
  'extreme-wide',
  'wide',
  'medium-wide',
  'medium',
  'medium-close-up',
  'close-up',
  'extreme-close-up',
] as const;
export type CameraShotSize = (typeof CAMERA_SHOT_SIZES)[number];

export const CAMERA_MOVEMENTS = [
  'static',
  'push-in',
  'pull-out',
  'pan-left',
  'pan-right',
  'tilt-up',
  'tilt-down',
  'crane-up',
  'crane-down',
  'dolly-track',
  'orbit',
  'whip-pan',
  'handheld',
] as const;
export type CameraMovementPath = (typeof CAMERA_MOVEMENTS)[number];

export const CAMERA_PACINGS = ['slow', 'measured', 'dynamic', 'snappy', 'frenetic'] as const;
export type CameraPacing = (typeof CAMERA_PACINGS)[number];

export interface CameraPreset {
  id: string;
  name: string;
  style: CameraStyle;
  shotSize: CameraShotSize;
  lensAngle: string;
  movementPath: CameraMovementPath;
  pacing: CameraPacing;
  description: string;
  promptSnippet: string;
  source: 'builtin' | 'user' | 'ai';
  approved: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface CameraPresetInput {
  id?: string;
  name: string;
  style: CameraStyle;
  shotSize: CameraShotSize;
  lensAngle: string;
  movementPath: CameraMovementPath;
  pacing: CameraPacing;
  description?: string;
  promptSnippet?: string;
  source?: 'builtin' | 'user' | 'ai';
  approved?: boolean;
}

export interface CameraPresetProposal {
  preset: CameraPresetInput;
  rationale: string;
  provider: string;
  model: string;
  costUsd: number;
}

export interface VideoCameraControlMapping {
  presetId: string;
  presetName: string;
  modelId: string;
  provider: string;
  modelStatus: 'verified' | 'unverified' | 'deprecated' | 'unknown';
  cameraControls: Record<string, unknown>;
  promptText: string;
  ffmpegFallbackMove: string;
  clampedLimits: {
    durationSec?: number;
    aspect?: string;
  };
  warnings: string[];
}

// ─── 3. Novel Library ────────────────────────────────────────────────────────

export interface NovelChapter {
  id: string;
  projectId: string;
  projectTitle: string;
  seasonNumber: number;
  chapterNumber: number;
  title: string;
  text: string;
  audioPath: string | null;
  audioVoice: string | null;
  audioDurationSec: number | null;
  version: number;
  createdAt: number;
  updatedAt: number;
}

export interface NovelVersion {
  id: string;
  chapterId: string;
  version: number;
  title: string;
  text: string;
  audioPath: string | null;
  audioVoice: string | null;
  note: string;
  createdAt: number;
}

export interface NovelSaveInput {
  id?: string;
  projectId: string;
  projectTitle?: string;
  seasonNumber: number;
  chapterNumber: number;
  title: string;
  text: string;
  audioPath?: string | null;
  audioVoice?: string | null;
  audioDurationSec?: number | null;
  note?: string;
  /** True when regenerating text/audio so the previous version is explicitly archived. */
  regenerate?: boolean;
}

export type NovelExportFormat = 'docx' | 'pdf' | 'txt';

export interface NovelExportResult {
  path: string;
  format: NovelExportFormat;
  bytes: number;
}

// ─── 4. IPC Bridge APIs ──────────────────────────────────────────────────────

export interface ConsistencyApi {
  list(filter?: {
    scope?: ConsistencyScope | 'all';
    projectId?: string | null;
    type?: ConsistencyEntityType | 'all';
    query?: string;
  }): Promise<ConsistencyEntity[]>;
  get(id: string): Promise<ConsistencyEntity | null>;
  save(input: ConsistencySaveInput): Promise<{ ok: boolean; entity?: ConsistencyEntity; error?: string }>;
  remove(id: string): Promise<{ ok: boolean }>;
  copyToScope(input: {
    id: string;
    scope: ConsistencyScope;
    projectId?: string | null;
  }): Promise<{ ok: boolean; entity?: ConsistencyEntity; error?: string }>;
  versions(entityId: string): Promise<ConsistencyVersion[]>;
  restore(input: { entityId: string; version: number }): Promise<{ ok: boolean; entity?: ConsistencyEntity; error?: string }>;
  lint(input: { prompt: string; projectId?: string | null; declarations?: { name: string; type: 'character' | 'place' }[] }): Promise<TagLintReport>;
  rewriteTag(input: { prompt: string; fromTag: string; toTag: string }): Promise<string>;
  exportBundle(filter?: { scope?: ConsistencyScope | 'all'; projectId?: string | null }): Promise<ConsistencyExportBundle>;
  importBundle(input: {
    bundle: ConsistencyExportBundle;
    targetScope?: ConsistencyScope;
    targetProjectId?: string | null;
  }): Promise<{ imported: ConsistencyEntity[]; skipped: number }>;
  pickFile(kind: 'image' | 'audio'): Promise<{ ok: boolean; path?: string; canceled?: boolean }>;
}

export interface CameraApi {
  list(filter?: { style?: CameraStyle | 'all'; query?: string }): Promise<CameraPreset[]>;
  save(input: CameraPresetInput): Promise<{ ok: boolean; preset?: CameraPreset; error?: string }>;
  remove(id: string): Promise<{ ok: boolean }>;
  propose(input: { style: CameraStyle; intent: string }): Promise<CameraPresetProposal>;
  mapToModel(input: {
    presetId: string;
    modelId: string;
    requestedDurationSec?: number;
    requestedAspect?: string;
  }): Promise<VideoCameraControlMapping | null>;
}

export interface NovelsApi {
  list(filter?: { projectId?: string; seasonNumber?: number; query?: string }): Promise<NovelChapter[]>;
  get(id: string): Promise<NovelChapter | null>;
  save(input: NovelSaveInput): Promise<{ ok: boolean; chapter?: NovelChapter; error?: string }>;
  remove(id: string): Promise<{ ok: boolean }>;
  versions(chapterId: string): Promise<NovelVersion[]>;
  restore(input: { chapterId: string; version: number }): Promise<{ ok: boolean; chapter?: NovelChapter; error?: string }>;
  exportChapter(input: { chapterId: string; format: NovelExportFormat }): Promise<{
    ok: boolean;
    result?: NovelExportResult;
    error?: string;
  }>;
  narrate(input: { chapterId: string; voice?: string }): Promise<{
    ok: boolean;
    chapter?: NovelChapter;
    error?: string;
  }>;
}

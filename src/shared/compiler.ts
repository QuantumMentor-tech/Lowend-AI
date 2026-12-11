import type { ConsistencyEntityType } from './libraries';

export type AssetPriorityRole =
  | 'speaking_character'
  | 'main_place'
  | 'key_object'
  | 'tool'
  | 'building'
  | 'style';

export type TagSyntaxMode = 'bracket_image' | 'at_image' | 'at_element' | 'inline_name';

export type AudioStrategy =
  | 'native_with_reference'
  | 'native_without_reference'
  | 'silent_plus_tts_overlay';

export type FrameExecutionMode =
  | 'references_only'
  | 'start_end_frames'
  | 'two_pass_first_frame_then_video'
  | 'multi_keyframe'
  | 'split_subclips_and_stitch';

export interface CompiledAssetRef {
  entityId: string;
  name: string;
  originalTag: string;
  modelToken: string;
  type: ConsistencyEntityType | 'style';
  priorityRole: AssetPriorityRole;
  imagePath: string | null;
  voiceAudioPath: string | null;
}

export interface DroppedAsset {
  entityId: string;
  name: string;
  originalTag: string;
  type: ConsistencyEntityType | 'style';
  priorityRole: AssetPriorityRole;
  reason: string;
}

export interface CompiledSubClip {
  subClipIndex: number;
  label: string;
  prompt: string;
  frameSlots: ('start' | 'middle' | 'end')[];
  framePaths: string[];
  durationSec: number;
  chainFromPreviousLastFrame: boolean;
}

export interface ScenePreflight {
  sceneIndex: number;
  title: string;
  modelId: string;
  provider: string;
  tagSyntax: TagSyntaxMode;
  compiledPrompt: string;
  attachedAssets: CompiledAssetRef[];
  droppedAssets: DroppedAsset[];
  frameMode: FrameExecutionMode;
  stitchSubClips: boolean;
  subClips: CompiledSubClip[];
  audioStrategy: AudioStrategy;
  durationSec: number;
  resolution: string;
  aspect: string;
  warnings: string[];
  estimatedCostUsd: number;
  /** Exact JSON payload that would be sent to the provider (for Dry Run). */
  exactRequestPayload: Record<string, unknown>;
}

export interface CompiledRenderResult {
  jobId: string;
  projectId: string;
  modelId: string;
  provider: string;
  sceneResults: {
    sceneIndex: number;
    clipPaths: string[];
    stitchedPath: string;
    lastFramePath: string | null;
    providerUsed: string;
    attempts: number;
    compiledRequest: Record<string, unknown>;
  }[];
  finalStitchedPath: string;
  createdAt: number;
}

export interface CompilerApi {
  preflight(input: {
    projectId: string;
    breakdown: import('./director').SceneBreakdown;
    modelId: string;
    requestedDurationSec?: number;
    requestedResolution?: string;
    requestedAspect?: string;
    preferTwoPassOnConflict?: boolean;
  }): Promise<{ ok: boolean; preflights?: ScenePreflight[]; error?: string }>;
  submit(input: {
    projectId: string;
    breakdown: import('./director').SceneBreakdown;
    modelId: string;
    failoverModels?: string[];
    requestedDurationSec?: number;
    requestedResolution?: string;
    requestedAspect?: string;
    preferTwoPassOnConflict?: boolean;
  }): Promise<{ ok: boolean; result?: CompiledRenderResult; error?: string }>;
}

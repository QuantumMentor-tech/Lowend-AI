import type { ConsistencyEntity } from './libraries';
import type { DiffLine } from './providers';
import type { StudioProjectType } from './studio';

export const STORY_INPUT_KINDS = [
  'description',
  'lore',
  'partial_script',
  'transcript',
] as const;
export type StoryInputKind = (typeof STORY_INPUT_KINDS)[number];

export interface ProjectSetupInput {
  directorProvider: string;
  directorModel: string;
  title: string;
  type: StudioProjectType;
  seasons: number;
  parts: number;
  episodesPerSeason: number;
  sceneFrameMode: 2 | 3;
  genres: string[];
  visualStyle: string;
  culturalVersion: string;
  storyInputKind: StoryInputKind;
  storyInputText: string;
  transcriptRightsConfirmed: boolean;
}

export interface StoryBibleDraft {
  title: string;
  logline: string;
  premise: string;
  themes: string[];
  setting: string;
  tone: string;
  visualDirection: string;
  culturalNotes: string;
  actOutline: string[];
  rawText: string;
  provider: string;
  model: string;
}

export interface GeneratedCharacter {
  name: string;
  tag: string;
  role: string;
  bio: string;
  relationships: string[];
  face: string;
  body: string;
  attire: string;
  voicePrompt: string;
  voiceStyle: string;
  suggestedVoice: string;
}

export interface GeneratedWorldEntity {
  type: 'place' | 'building' | 'object' | 'tool';
  name: string;
  tag: string;
  description: string;
  visualPrompt: string;
}

export interface GeneratedCastAndWorld {
  characters: GeneratedCharacter[];
  places: GeneratedWorldEntity[];
  buildings: GeneratedWorldEntity[];
  objects: GeneratedWorldEntity[];
  tools: GeneratedWorldEntity[];
  provider: string;
  model: string;
}

export interface ApproveEntitiesResult {
  projectId: string;
  folderPath: string;
  docxPath: string;
  registeredCount: number;
  entities: ConsistencyEntity[];
}

export interface NoveliseEpisodeInput {
  projectId: string;
  projectTitle: string;
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  chunks?: number;
  directorProvider?: string;
  directorModel?: string;
}

export interface ChunkedTtsProgress {
  chapterId: string;
  totalChunks: number;
  completedChunks: number;
  status: 'running' | 'paused' | 'done' | 'error';
  chunkPaths: string[];
  outputPath: string | null;
  error?: string;
}

export interface NovelEditChatInput {
  chapterId: string;
  instruction: string;
  currentText: string;
  directorProvider?: string;
  directorModel?: string;
}

export interface NovelEditChatResult {
  chapterId: string;
  proposedText: string;
  rationale: string;
  diff: DiffLine[];
  stats: { added: number; removed: number; unchanged: number };
  provider: string;
  model: string;
}

// ─── Part 4: Asset-First Rule (Consistency Sheets + Voices/) ─────────────────

export interface DirectorMediaStatus {
  status: 'usable' | 'placeholder' | 'failed' | 'user-supplied';
  provenance: 'generated' | 'imported' | 'existing' | 'none';
  detail?: string;
}

export interface ConsistencyAssetItem {
  entityId: string;
  type: 'character' | 'place' | 'building' | 'object' | 'tool';
  name: string;
  tag: string;
  imagePath: string;
  imageDataUrl?: string;
  voiceAudioPath?: string | null;
  voiceAudioDataUrl?: string | null;
  voicePrompt?: string;
  imageStatus?: DirectorMediaStatus;
  voiceStatus?: DirectorMediaStatus;
}

export interface Part4AssetsState {
  projectId: string;
  imageModel: string;
  ttsProvider: string;
  ttsVoice: string;
  items: ConsistencyAssetItem[];
  approved: boolean;
  approvedAt: number | null;
}

// ─── Part 5: Novel -> Episode Screenplay ─────────────────────────────────────

export interface ScreenplayDraft {
  projectId: string;
  chapterId: string;
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  screenplayText: string;
  scriptFilePath: string;
  approved: boolean;
  provider: string;
  model: string;
}

// ─── Part 6: Strict Schema-Backed Scene Breakdown + Keyframes ────────────────

export interface SceneDialogueLine {
  character: string;
  line: string;
  emotionalTone: string;
}

export interface KeyframePrompt {
  slot: 'start' | 'middle' | 'end';
  prompt: string;
  imagePath?: string | null;
  imageStatus?: DirectorMediaStatus;
}

export interface SceneBreakdownItem {
  sceneIndex: number;
  title: string;
  dialogue: SceneDialogueLine[];
  cameraPresetId: string;
  cameraAngle: string;
  cameraMovement: string;
  characterBehavior: string;
  place: string;
  lightingAndShadows: string;
  weather: string;
  backgroundActivity: string;
  keyframePrompts: KeyframePrompt[];
}

export interface SceneBreakdown {
  projectId: string;
  sceneFrameMode: 2 | 3;
  scenes: SceneBreakdownItem[];
  approved: boolean;
  provider: string;
  model: string;
}

export interface DirectorApi {
  generateBible(input: ProjectSetupInput): Promise<{
    ok: boolean;
    projectId?: string;
    bible?: StoryBibleDraft;
    error?: string;
  }>;
  generateEntities(input: {
    projectId: string;
    setup: ProjectSetupInput;
    bible: StoryBibleDraft;
  }): Promise<{ ok: boolean; generated?: GeneratedCastAndWorld; error?: string }>;
  approveEntities(input: {
    projectId: string;
    generated: GeneratedCastAndWorld;
  }): Promise<{ ok: boolean; result?: ApproveEntitiesResult; error?: string }>;
  noveliseEpisode(input: NoveliseEpisodeInput): Promise<{
    ok: boolean;
    chapter?: import('./libraries').NovelChapter;
    novelFilePath?: string;
    chunksGenerated?: number;
    draftMode?: 'provider' | 'source' | 'template';
    error?: string;
  }>;
  ttsChunked(input: {
    chapterId: string;
    voice?: string;
    resumeFrom?: ChunkedTtsProgress | null;
  }): Promise<{ ok: boolean; progress?: ChunkedTtsProgress; error?: string }>;
  chatEditNovel(input: NovelEditChatInput): Promise<{
    ok: boolean;
    result?: NovelEditChatResult;
    error?: string;
  }>;
  generateAssets(input: {
    projectId: string;
    inspectOnly?: boolean;
    imageModel?: string;
    ttsProvider?: string;
    ttsVoice?: string;
  }): Promise<{ ok: boolean; state?: Part4AssetsState; breakdown?: SceneBreakdown; error?: string }>;
  approveAssets(input: {
    projectId: string;
    state: Part4AssetsState;
  }): Promise<{ ok: boolean; state?: Part4AssetsState; syncedCount?: number; error?: string }>;
  convertScreenplay(input: {
    projectId: string;
    chapterId: string;
    directorProvider?: string;
    directorModel?: string;
  }): Promise<{ ok: boolean; screenplay?: ScreenplayDraft; error?: string }>;
  chatEditScreenplay(input: {
    projectId: string;
    instruction: string;
    currentText: string;
    directorProvider?: string;
    directorModel?: string;
  }): Promise<{ ok: boolean; result?: NovelEditChatResult; error?: string }>;
  recreateEpisode(input: NoveliseEpisodeInput): Promise<{
    ok: boolean;
    chapter?: import('./libraries').NovelChapter;
    screenplay?: ScreenplayDraft;
    error?: string;
  }>;
  breakdownScenes(input: {
    projectId: string;
    screenplayText: string;
    sceneFrameMode: 2 | 3;
    directorProvider?: string;
    directorModel?: string;
  }): Promise<{ ok: boolean; breakdown?: SceneBreakdown; error?: string }>;
  renderKeyframes(input: {
    projectId: string;
    breakdown: SceneBreakdown;
    part4Approved: boolean;
    imageModel?: string;
  }): Promise<{ ok: boolean; breakdown?: SceneBreakdown; renderedCount?: number; error?: string }>;
  approveBreakdown(input: {
    projectId: string;
    breakdown: SceneBreakdown;
  }): Promise<{ ok: boolean; breakdown?: SceneBreakdown; canStartPart7?: boolean; error?: string }>;
}

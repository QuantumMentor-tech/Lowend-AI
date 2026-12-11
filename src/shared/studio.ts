// Studio mode: long-form project types, stage approvals, continuity ledger and
// the folder/doc contracts. Shared by main, renderer and tests.
import type { LookSettings } from './look';
import type { MusicPlan } from './music';
import type { NarrationSettings } from './providers';

export type StudioProjectType = 'film' | 'series' | 'short' | 'standalone';

export const STUDIO_PROJECT_TYPES: readonly StudioProjectType[] = ['film', 'series', 'short', 'standalone'];

export const PROJECT_TYPE_LABEL: Record<StudioProjectType, string> = {
  film: 'Film / Movie',
  series: 'Series / Drama',
  short: 'Short / Micro-drama',
  standalone: 'Standalone video',
};

/** The eight production parts, in approval order. */
export type StudioStage = 'script' | 'cast' | 'places' | 'storyboard' | 'voice' | 'look' | 'music' | 'build';

export const STUDIO_STAGE_ORDER: readonly StudioStage[] = [
  'script',
  'cast',
  'places',
  'storyboard',
  'voice',
  'look',
  'music',
  'build',
];

export const STUDIO_STAGE_LABEL: Record<StudioStage, string> = {
  script: 'Script',
  cast: 'Cast',
  places: 'Places',
  storyboard: 'Storyboard',
  voice: 'Voice',
  look: 'Look',
  music: 'Music & sound',
  build: 'Build',
};

export interface StudioFormatSettings {
  /** Film/Movie: number of parts (1 = a single film). */
  parts: number;
  /** Film/Series: number of seasons. */
  seasons: number;
  /** Series: episodes per season. */
  episodesPerSeason: number;
  /** Short/Micro-drama: total episodes. */
  episodes: number;
  /** Target seconds per episode/part. */
  episodeSeconds: number;
}

export const DEFAULT_STUDIO_FORMAT: Record<StudioProjectType, StudioFormatSettings> = {
  film: { parts: 4, seasons: 1, episodesPerSeason: 1, episodes: 1, episodeSeconds: 300 },
  series: { parts: 1, seasons: 1, episodesPerSeason: 8, episodes: 8, episodeSeconds: 1800 },
  short: { parts: 1, seasons: 1, episodesPerSeason: 1, episodes: 12, episodeSeconds: 120 },
  standalone: { parts: 1, seasons: 1, episodesPerSeason: 1, episodes: 1, episodeSeconds: 600 },
};

export interface StudioProgress {
  completedSeasons: number;
  completedEpisodes: number;
  completedParts: number;
  currentSeason: number;
  currentEpisode: number;
  currentPart: number;
  stage: StudioStage;
  updatedAt: number;
}

/** A durable approval. History is kept; the newest row per stage wins. */
export interface StudioApproval {
  stage: StudioStage;
  versionHash: string;
  user: string;
  time: number;
  stale: boolean;
}

export type StudioStageStatus = 'pending' | 'approved' | 'stale';

export interface StudioStageView {
  stage: StudioStage;
  status: StudioStageStatus;
  approvedAt: number | null;
  approvedBy: string | null;
  versionHash: string | null;
}

export interface StudioFolderInfo {
  root: string;
  folderName: string;
  folderPath: string;
}

export interface StudioSummary {
  id: string;
  season: number;
  episode: number;
  events: string[];
  characterStates: { character: string; state: string }[];
  relationshipChanges: { pair: string; change: string }[];
  openThreads: string[];
  sceneCitations: number[];
  approved: boolean;
  versionHash: string;
  updatedAt: number;
}

export interface StudioBible {
  text: string;
  approved: boolean;
  versionHash: string;
  updatedAt: number;
}

export type ContinuitySeverity = 'warning' | 'error';

export interface ContinuityIssue {
  code: 'dead-alive' | 'relationship' | 'missing-scene' | 'duplicate-episode';
  severity: ContinuitySeverity;
  message: string;
  summaryIds: string[];
  sceneIdx?: number;
}

export interface ContinuityContext {
  text: string;
  tokens: number;
  summaryIds: string[];
  bibleIncluded: boolean;
  truncated: boolean;
}

/** Everything needed to resume a title exactly where it stopped. */
export interface StudioSnapshot {
  form: Record<string, unknown>;
  project: unknown;
  look?: LookSettings | null;
  myStyleId?: string | null;
  lyrics?: string;
  linesPerPicture?: number;
  rhymeSettings?: unknown;
  narration?: NarrationSettings | null;
  music?: MusicPlan | null;
  render?: unknown;
  view?: string;
  focusScene?: number | null;
}

export interface StudioProjectState {
  projectId: string;
  title: string;
  type: StudioProjectType;
  format: StudioFormatSettings;
  snapshot: StudioSnapshot;
  progress: StudioProgress;
  stage: StudioStage;
  stages: StudioStageView[];
  approvals: StudioApproval[];
  folder: StudioFolderInfo | null;
  bible: StudioBible;
  summaries: StudioSummary[];
  createdAt: number;
  updatedAt: number;
}

export interface StudioLibraryEntry {
  projectId: string;
  title: string;
  type: StudioProjectType;
  progressText: string;
  completedSeasons: number;
  completedEpisodes: number;
  completedParts: number;
  currentSeason: number;
  currentEpisode: number;
  currentPart: number;
  format: StudioFormatSettings;
  lastStage: StudioStage;
  updatedAt: number;
  folderPath: string | null;
}

export interface StudioCreateInput {
  title: string;
  type: StudioProjectType;
  format?: Partial<StudioFormatSettings>;
  snapshot?: StudioSnapshot;
}

export interface StudioSaveInput {
  projectId: string;
  snapshot: StudioSnapshot;
  stage: StudioStage;
  progress?: Partial<Pick<StudioProgress, 'currentSeason' | 'currentEpisode' | 'currentPart'>>;
}

export interface StudioSummaryInput {
  id?: string;
  season: number;
  episode: number;
  events: string[];
  characterStates: { character: string; state: string }[];
  relationshipChanges: { pair: string; change: string }[];
  openThreads: string[];
  sceneCitations: number[];
}

export interface StudioApi {
  create(input: StudioCreateInput): Promise<StudioProjectState>;
  state(projectId: string): Promise<StudioProjectState | null>;
  list(): Promise<StudioLibraryEntry[]>;
  save(input: StudioSaveInput): Promise<StudioProjectState>;
  setPosition(
    projectId: string,
    position: Partial<
      Pick<
        StudioProgress,
        | 'currentSeason'
        | 'currentEpisode'
        | 'currentPart'
        | 'completedSeasons'
        | 'completedEpisodes'
        | 'completedParts'
        | 'stage'
      >
    >,
  ): Promise<StudioProjectState>;
  approve(projectId: string, stage: StudioStage): Promise<StudioProjectState>;
  rename(projectId: string, title: string): Promise<StudioProjectState>;
  regenerateDoc(projectId: string): Promise<{ ok: boolean; path?: string; error?: string }>;
  continuity: {
    saveBible(projectId: string, text: string): Promise<StudioProjectState>;
    approveBible(projectId: string): Promise<StudioProjectState>;
    saveSummary(projectId: string, input: StudioSummaryInput): Promise<StudioProjectState>;
    approveSummary(projectId: string, summaryId: string): Promise<StudioProjectState>;
    check(projectId: string): Promise<ContinuityIssue[]>;
    context(projectId: string, budgetTokens: number, query?: string): Promise<ContinuityContext>;
  };
}

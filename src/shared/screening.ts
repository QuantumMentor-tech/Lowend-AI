import type { EditorTimeline } from './editor';
import type { SceneBreakdownItem } from './director';

export interface ScreeningTake {
  takeId: string;
  takeNumber: number;
  clipPath: string;
  lastFramePath: string | null;
  provider: string;
  modelId: string;
  durationSec: number;
  compiledRequest: Record<string, unknown>;
  createdAt: number;
}

export interface ScreeningScene {
  sceneIndex: number;
  title: string;
  prompt: string;
  approved: boolean;
  activeTakeId: string | null;
  takes: ScreeningTake[];
  breakdownItem?: SceneBreakdownItem;
}

export interface ScreeningEpisode {
  id: string;
  projectId: string;
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  approved: boolean;
  approvedAt: number | null;
  modelId: string;
  stitchedVideoPath: string | null;
  scenes: ScreeningScene[];
  timeline: EditorTimeline | null;
  createdAt: number;
  updatedAt: number;
}

export type ScreeningExportFormat = 'mp4' | 'timeline_json' | 'fcpxml' | 'premiere' | 'edl' | 'srt';

export interface ScreeningExportResult {
  path: string;
  format: ScreeningExportFormat;
  bytes: number;
}

export interface ScreeningApi {
  list(projectId?: string): Promise<ScreeningEpisode[]>;
  get(id: string): Promise<ScreeningEpisode | null>;
  save(episode: Partial<ScreeningEpisode> & { projectId: string; title: string }): Promise<{
    ok: boolean;
    episode?: ScreeningEpisode;
    error?: string;
  }>;
  approveScene(input: { episodeId: string; sceneIndex: number }): Promise<{
    ok: boolean;
    episode?: ScreeningEpisode;
    error?: string;
  }>;
  regenerateScene(input: {
    episodeId: string;
    sceneIndex: number;
    modelId?: string;
  }): Promise<{
    ok: boolean;
    episode?: ScreeningEpisode;
    take?: ScreeningTake;
    error?: string;
  }>;
  selectTake(input: { episodeId: string; sceneIndex: number; takeId: string }): Promise<{
    ok: boolean;
    episode?: ScreeningEpisode;
    error?: string;
  }>;
  approveEpisode(episodeId: string): Promise<{
    ok: boolean;
    episode?: ScreeningEpisode;
    error?: string;
  }>;
  exportEpisode(input: { episodeId: string; format: ScreeningExportFormat }): Promise<{
    ok: boolean;
    result?: ScreeningExportResult;
    error?: string;
  }>;
  exportTimelineJson(episodeId: string): Promise<{ ok: boolean; json?: string; error?: string }>;
  importTimelineJson(input: { episodeId: string; json: string }): Promise<{
    ok: boolean;
    episode?: ScreeningEpisode;
    error?: string;
  }>;
}

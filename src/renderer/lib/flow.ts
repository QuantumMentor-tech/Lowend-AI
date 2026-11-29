import type { PageId } from './pages';
import type { WorkspaceView } from '../features/script/useScriptWorkspace';

/** The eight stages of making one video, in the order they matter. */
export type FlowStage = 'script' | 'voice' | 'look' | 'cast' | 'places' | 'storyboard' | 'music' | 'build';

export interface FlowStageDef {
  id: FlowStage;
  labelKey: string;
  /** A workspace tab, or another page when the stage lives elsewhere. */
  view?: WorkspaceView;
  page?: PageId;
}

export const FLOW_STAGES: readonly FlowStageDef[] = [
  { id: 'script', labelKey: 'flow.script', view: 'create' },
  { id: 'voice', labelKey: 'flow.voice', page: 'voice' },
  { id: 'look', labelKey: 'flow.look', view: 'look' },
  { id: 'cast', labelKey: 'flow.cast', page: 'cast' },
  { id: 'places', labelKey: 'flow.places', page: 'cast' },
  { id: 'storyboard', labelKey: 'flow.storyboard', view: 'board' },
  { id: 'music', labelKey: 'flow.music', view: 'music' },
  { id: 'build', labelKey: 'flow.build', view: 'build' },
];

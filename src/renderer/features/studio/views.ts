import type { StudioStage } from '../../../shared/studio';
import type { WorkspaceView } from '../script/useScriptWorkspace';

export const STAGE_VIEW: Record<StudioStage, WorkspaceView> = {
  script: 'create',
  cast: 'cast',
  places: 'places',
  storyboard: 'board',
  voice: 'voice',
  look: 'look',
  music: 'music',
  build: 'build',
};

export function viewForStage(stage: StudioStage): WorkspaceView {
  return STAGE_VIEW[stage] ?? 'create';
}

export function stageForView(view: WorkspaceView): StudioStage {
  const entries = Object.entries(STAGE_VIEW) as [StudioStage, WorkspaceView][];
  return entries.find(([, target]) => target === view)?.[0] ?? 'script';
}

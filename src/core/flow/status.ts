import { parseScript } from '../script';

export type FlowStage =
  | 'script'
  | 'voice'
  | 'look'
  | 'cast'
  | 'places'
  | 'storyboard'
  | 'music'
  | 'build';

export const FLOW_STAGE_ORDER: FlowStage[] = [
  'script',
  'voice',
  'look',
  'cast',
  'places',
  'storyboard',
  'music',
  'build',
];

export type StageState = 'not_started' | 'in_progress' | 'ready' | 'needs_attention' | 'locked' | 'done';

export interface StageRequirement {
  label: string;
  stage: FlowStage;
}

export interface StageStatus {
  stage: FlowStage;
  status: StageState;
  summary: string;
  requirements: StageRequirement[];
  optional?: boolean;
}

export interface FlowProjectState {
  script: string;
  scenes: number;
  cast: number;
  places: number;
  voice: { provider: string; voice: string } | null;
  voiceEngineAvailable?: boolean;
  lookConfigured?: boolean;
  musicConfigured?: boolean;
  picturesReady?: number;
  picturesTotal?: number;
}

const STAGE: FlowStage[] = FLOW_STAGE_ORDER;

export type StageStatusMap = Record<FlowStage, StageStatus>;

function status(
  stage: FlowStage,
  state: StageState,
  summary: string,
  requirements: StageRequirement[] = [],
  optional = false,
): StageStatus {
  return { stage, status: state, summary, requirements, optional };
}

/** Pure status matrix for the one-stepper workspace. */
export function getStageStatus(project: FlowProjectState): StageStatusMap {
  const parsedScenes = parseScript(project.script).scenes.length;
  const scenes = Math.max(project.scenes, parsedScenes);
  const hasScenes = scenes > 0;
  const total = project.picturesTotal ?? scenes;
  const ready = project.picturesReady ?? 0;
  const voice = project.voice;

  const script = hasScenes
    ? status('script', 'done', `${scenes} scene${scenes === 1 ? '' : 's'}`)
    : status('script', project.script.trim() ? 'in_progress' : 'not_started', project.script.trim() ? 'Add at least one scene heading' : 'Write the script');

  const voiceStatus = voice
    ? status('voice', 'done', `Voice: ${voice.provider} · ${voice.voice}`)
    : status('voice', 'done', 'Default voices');
  const look = project.lookConfigured
    ? status('look', 'done', 'Custom look')
    : status('look', 'done', 'Default look');
  const cast =
    project.cast > 0
      ? status('cast', 'done', `${project.cast} character${project.cast === 1 ? '' : 's'}`)
      : status('cast', 'done', 'Skipped — no characters', [], true);
  const places =
    project.places > 0
      ? status('places', 'done', `${project.places} place${project.places === 1 ? '' : 's'}`)
      : status('places', 'done', 'Skipped — no places', [], true);

  const storyboard = !hasScenes
    ? status('storyboard', 'locked', 'Needs scenes', [{ label: 'Write at least one scene', stage: 'script' }])
    : total > 0 && ready >= total
      ? status('storyboard', 'done', `${scenes} scenes · all pictures ready`)
      : status('storyboard', 'in_progress', `${ready} of ${total || scenes} pictures ready`);

  const music = !hasScenes
    ? status('music', 'locked', 'Needs scenes', [{ label: 'Write at least one scene', stage: 'script' }])
    : project.musicConfigured
      ? status('music', 'done', 'Music plan ready')
      : status('music', 'in_progress', 'No music plan yet');

  const buildRequirements: StageRequirement[] = [];
  if (!hasScenes) buildRequirements.push({ label: 'Write at least one scene', stage: 'script' });
  if (project.voiceEngineAvailable === false) {
    buildRequirements.push({ label: 'Install or choose a voice engine', stage: 'voice' });
  }
  const missingPictures = Math.max(0, (total || scenes) - ready);
  const build =
    buildRequirements.length > 0
      ? status('build', 'locked', 'Not ready to build', buildRequirements)
      : missingPictures > 0
        ? status('build', 'needs_attention', `Will auto-fill ${missingPictures} picture${missingPictures === 1 ? '' : 's'}`)
        : status('build', 'ready', 'Ready to build');

  return {
    script,
    voice: voiceStatus,
    look,
    cast,
    places,
    storyboard,
    music,
    build,
  };
}

export function firstOpenStage(map: StageStatusMap): FlowStage {
  return STAGE.find((stage) => map[stage].status !== 'locked') ?? 'script';
}

export function nextStage(stage: FlowStage): FlowStage | null {
  const index = STAGE.indexOf(stage);
  return index >= 0 && index < STAGE.length - 1 ? STAGE[index + 1] : null;
}

export function previousStage(stage: FlowStage): FlowStage | null {
  const index = STAGE.indexOf(stage);
  return index > 0 ? STAGE[index - 1] : null;
}

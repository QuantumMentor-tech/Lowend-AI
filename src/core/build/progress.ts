// Maps a running build job to what the Build stage shows: the ordered stages,
// per-scene squares, an overall ETA and which scenes failed. Pure, so it is
// testable against hand-built jobs.
import type { JobInfo, JobStatus } from '../../shared/types';
import { PREVIEW_SCENES } from '../../shared/timeline';
import type { VisualSettings } from '../../shared/visuals';
import {
  type BuildProgress,
  type BuildSceneProgress,
  type BuildSceneState,
  type BuildStageId,
  type BuildStageProgress,
  type BuildStageState,
} from '../../shared/build';
import { planVisuals } from '../visuals/pacing';

export interface BuildProgressScene {
  idx: number;
  chapter: string;
  narration: string;
  imgPrompt: string;
  characterNames?: string[];
  placeName?: string | null;
}

export interface BuildProgressInput {
  job: JobInfo;
  scenes: BuildProgressScene[];
  preview: boolean;
  /** Fine-grained progress inside the running step (0-100), if any. */
  stepProgress?: number | null;
  now?: number;
}

const DEFAULT_VISUAL: VisualSettings = { pacing: 'normal', source: 'auto', aspect: '16:9', mood: '' };

const STAGE_WEIGHT: Record<BuildStageId, (scenes: number, pictures: number) => number> = {
  voice: (scenes) => Math.max(1, scenes),
  pictures: (_scenes, pictures) => Math.max(1, pictures),
  captions: () => 1,
  music: () => 1,
  render: () => 2,
  export: () => 1,
};

function stageState(steps: { status: string }[]): BuildStageState {
  if (steps.length === 0) return 'pending';
  if (steps.some((step) => step.status === 'failed')) return 'failed';
  if (steps.every((step) => step.status === 'done')) return 'done';
  if (steps.some((step) => step.status === 'running')) return 'running';
  return 'pending';
}

function sceneStateFromSteps(voice: string | null, picture: string | null): BuildSceneState {
  if (voice === 'failed' || picture === 'failed') return 'failed';
  if (voice === 'running' || picture === 'running') return 'running';
  if (voice === 'done' && (picture === 'done' || picture === null)) return 'done';
  if (voice === 'done' && picture === 'pending') return 'running';
  return 'pending';
}

export function mapBuildProgress(input: BuildProgressInput): BuildProgress {
  const { job } = input;
  const now = input.now ?? Date.now();
  const ordered = [...input.scenes].sort((a, b) => a.idx - b.idx);
  const covered = input.preview ? ordered.slice(0, PREVIEW_SCENES) : ordered;

  const visual = (job.params.visual as VisualSettings | undefined) ?? DEFAULT_VISUAL;
  const plan = planVisuals(covered, visual);
  const groupIndexByScene = new Map<number, number>();
  for (const group of plan.groups) {
    for (const grouped of group.scenes) groupIndexByScene.set(grouped.idx, group.index);
  }

  const stepByKey = new Map(job.steps.map((step) => [step.key, step]));
  const voiceSteps = job.steps.filter((step) => step.key.startsWith('voice-'));
  const pictureSteps = job.steps.filter((step) => step.key.startsWith('picture-'));
  const timelineStep = stepByKey.get('timeline');
  const renderStep = stepByKey.get('render');
  const exportStep = stepByKey.get('export');

  const percentOf = (steps: { status: string }[]): number => {
    if (steps.length === 0) return 0;
    const done = steps.filter((step) => step.status === 'done').length;
    return Math.round((done / Math.max(1, steps.length)) * 100);
  };

  const stage = (
    id: BuildStageId,
    state: BuildStageState,
    percent: number,
    done: number,
    total: number,
  ): BuildStageProgress => ({
    id,
    label: `build.stage.${id}`,
    state,
    percent: Math.max(0, Math.min(100, percent)),
    done,
    total,
    etaSec: null,
  });

  const timelineState = stageState(timelineStep ? [timelineStep] : []);
  const renderState = stageState(renderStep ? [renderStep] : []);

  const doneCount = (steps: { status: string }[]): number =>
    steps.filter((step) => step.status === 'done').length;

  const stages: BuildStageProgress[] = [
    stage('voice', stageState(voiceSteps), percentOf(voiceSteps), doneCount(voiceSteps), voiceSteps.length),
    stage(
      'pictures',
      stageState(pictureSteps),
      percentOf(pictureSteps),
      doneCount(pictureSteps),
      pictureSteps.length,
    ),
    stage(
      'captions',
      timelineState,
      timelineState === 'done' ? 100 : timelineState === 'running' ? 50 : 0,
      timelineState === 'done' ? 1 : 0,
      1,
    ),
    stage(
      'music',
      timelineState,
      timelineState === 'done' ? 100 : timelineState === 'running' ? 50 : 0,
      timelineState === 'done' ? 1 : 0,
      1,
    ),
    stage(
      'render',
      renderState,
      renderState === 'done'
        ? 100
        : renderState === 'running'
          ? Math.round(5 + Math.max(0, Math.min(100, input.stepProgress ?? 0)) * 0.95)
          : 0,
      renderState === 'done' ? 1 : 0,
      1,
    ),
    stage(
      'export',
      stageState(exportStep ? [exportStep] : []),
      stageState(exportStep ? [exportStep] : []) === 'done' ? 100 : 0,
      stageState(exportStep ? [exportStep] : []) === 'done' ? 1 : 0,
      1,
    ),
  ];

  const status: JobStatus = job.status;
  const overall = Math.max(0, Math.min(100, Math.round(job.progress)));
  const startedAt = job.startedAt ?? job.createdAt;
  const elapsed = Math.max(0, (now - startedAt) / 1000);
  const etaSec =
    (status === 'running' || status === 'queued' || status === 'paused') && overall > 2 && overall < 100
      ? Math.max(1, Math.round((elapsed * (100 - overall)) / overall))
      : status === 'done'
        ? 0
        : null;

  // Split the remaining time across the stages that are not finished, weighted
  // by their unit counts, so each row can show its own countdown.
  const remaining = stages.filter((entry) => entry.state !== 'done');
  const totalWeight = remaining.reduce(
    (sum, entry) => sum + STAGE_WEIGHT[entry.id](covered.length, plan.pictureCount),
    0,
  );
  if (etaSec !== null && totalWeight > 0) {
    for (const entry of stages) {
      if (entry.state === 'done') {
        entry.etaSec = 0;
        continue;
      }
      const weight = STAGE_WEIGHT[entry.id](covered.length, plan.pictureCount);
      entry.etaSec = entry.state === 'running' ? Math.max(1, Math.round((etaSec * weight) / totalWeight)) : null;
    }
  }

  const scenes: BuildSceneProgress[] = ordered.map((scene) => {
    if (!covered.some((entry) => entry.idx === scene.idx)) {
      return { idx: scene.idx, state: 'skipped', error: null };
    }
    const voiceStep = stepByKey.get(`voice-${scene.idx}`);
    const groupIndex = groupIndexByScene.get(scene.idx);
    const pictureStep = groupIndex === undefined ? null : stepByKey.get(`picture-${groupIndex}`);
    const state = sceneStateFromSteps(voiceStep?.status ?? null, pictureStep?.status ?? null);
    return {
      idx: scene.idx,
      state,
      error: voiceStep?.error ?? pictureStep?.error ?? null,
    };
  });

  return { stages, scenes, overall, etaSec, status };
}

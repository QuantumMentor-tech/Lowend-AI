import { describe, expect, it } from 'vitest';
import type { JobInfo, JobStepInfo, JobStatus } from '../../src/shared/types';
import { planVisuals } from '../../src/core/visuals/pacing';
import { mapBuildProgress } from '../../src/core/build/progress';

const SCENES = 200;

function scenes(count: number) {
  return Array.from({ length: count }, (_, idx) => ({
    idx,
    chapter: `Chapter ${Math.floor(idx / 10) + 1}`,
    narration: 'A short line that keeps the story moving at a steady pace.',
    dialogue: [],
    imgPrompt: `scene ${idx}`,
    characterNames: [],
    placeName: null,
  }));
}

function steps(): JobStepInfo[] {
  const out: JobStepInfo[] = [];
  for (let idx = 0; idx < SCENES; idx++) {
    out.push({ index: out.length, key: `voice-${idx}`, title: '', status: 'done', attempts: 1, durationMs: 500, error: null, cached: false });
  }
  for (let group = 0; group < 80; group++) {
    out.push({ index: out.length, key: `picture-${group}`, title: '', status: group < 40 ? 'done' : 'pending', attempts: 1, durationMs: group < 40 ? 900 : null, error: null, cached: false });
  }
  for (const key of ['timeline', 'render', 'export']) {
    out.push({ index: out.length, key, title: '', status: 'pending', attempts: 0, durationMs: null, error: null, cached: false });
  }
  return out;
}

function job(status: JobStatus, list: JobStepInfo[]): JobInfo {
  return {
    id: 'perf', kind: 'render.build', title: 'perf',
    status,
    totalSteps: list.length,
    completedSteps: list.filter((step) => step.status === 'done').length,
    currentStep: 0,
    progress: 45,
    attempts: 1,
    maxAttempts: 3,
    error: null,
    errorKind: null,
    createdAt: 0,
    updatedAt: 1000,
    startedAt: 0,
    finishedAt: null,
    heartbeatAt: 1000,
    recoveredCount: 0,
    params: { mode: 'full', preview: false, scenes: scenes(SCENES) },
    steps: list,
  };
}

describe('200-scene storyboard', () => {
  it('plans visuals for 200 scenes quickly', () => {
    const input = scenes(SCENES);
    const started = performance.now();
    const plan = planVisuals(input, { pacing: 'normal', source: 'auto', aspect: '16:9', mood: '' });
    const elapsed = performance.now() - started;
    expect(plan.groups.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(250);
  });

  it('maps build progress for 200 scenes inside one frame budget', () => {
    const list = steps();
    const started = performance.now();
    const progress = mapBuildProgress({ job: job('running', list), scenes: scenes(SCENES), preview: false, now: 60_000 });
    const elapsed = performance.now() - started;
    expect(progress.scenes).toHaveLength(SCENES);
    expect(progress.stages).toHaveLength(6);
    expect(elapsed).toBeLessThan(250);
  });
});

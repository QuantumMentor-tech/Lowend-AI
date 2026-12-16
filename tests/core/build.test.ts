import { describe, expect, it } from 'vitest';
import type { JobInfo, JobStepInfo, StepStatus } from '../../src/shared/types';
import type { JobStatus } from '../../src/shared/types';
import { estimateBuild, formatTimeRange, formatUsdRange } from '../../src/core/build/estimate';
import { buildPreflight, type BuildPreflightInput } from '../../src/core/build/preflight';
import { mapBuildProgress } from '../../src/core/build/progress';
import { placeholderPng } from '../../src/core/build/placeholder';

function step(key: string, status: StepStatus, extra: Partial<JobStepInfo> = {}): JobStepInfo {
  return {
    index: 0,
    key,
    title: key,
    status,
    attempts: status === 'pending' ? 0 : 1,
    durationMs: status === 'done' ? 1200 : null,
    error: extra.error ?? null,
    cached: extra.cached ?? false,
  };
}

function job(status: JobStatus, steps: JobStepInfo[], extra: Partial<JobInfo> = {}): JobInfo {
  return {
    id: 'job-build',
    kind: 'render.build',
    title: 'Build everything',
    status,
    totalSteps: steps.length,
    completedSteps: steps.filter((entry) => entry.status === 'done').length,
    currentStep: 0,
    progress: steps.length ? Math.round((steps.filter((entry) => entry.status === 'done').length / steps.length) * 100) : 0,
    attempts: 0,
    maxAttempts: 3,
    error: null,
    errorKind: null,
    createdAt: 1_000,
    updatedAt: 2_000,
    startedAt: 1_000,
    finishedAt: null,
    heartbeatAt: null,
    recoveredCount: 0,
    params: {},
    steps,
    ...extra,
  };
}

const scenes = [
  { idx: 0, chapter: 'One', narration: 'a', imgPrompt: 'x' },
  { idx: 1, chapter: 'One', narration: 'b', imgPrompt: 'y' },
  { idx: 2, chapter: 'One', narration: 'c', imgPrompt: 'z' },
  { idx: 3, chapter: 'Two', narration: 'd', imgPrompt: 'w' },
];

describe('estimateBuild', () => {
  it('prices a single attempt low and includes retries in the high end', () => {
    const estimate = estimateBuild({
      sceneCount: 4,
      pictureCount: 2,
      voicePerSceneUsd: 0.01,
      pictureUsd: 0.05,
      videoDurationSec: 60,
      renderThroughput: 2,
      retryAttempts: 3,
    });
    expect(estimate.lowUsd).toBeCloseTo(0.14, 4);
    expect(estimate.highUsd).toBeCloseTo(0.42, 4);
    expect(estimate.lowSec).toBeLessThan(estimate.highSec);
    expect(estimate.currency).toBe('USD');
  });

  it('falls back to a sane throughput when the machine has not taught us one', () => {
    const estimate = estimateBuild({
      sceneCount: 1,
      pictureCount: 1,
      voicePerSceneUsd: 0,
      pictureUsd: 0,
      videoDurationSec: 10,
      renderThroughput: null,
    });
    expect(estimate.lowUsd).toBe(0);
    expect(estimate.lowSec).toBeGreaterThan(0);
  });

  it('formats ranges for the checklist', () => {
    const estimate = { lowUsd: 0.0021, highUsd: 0.0063, lowSec: 65, highSec: 140, currency: 'USD' };
    expect(formatUsdRange(estimate)).toBe('$0.002 – $0.006');
    expect(formatTimeRange(estimate)).toBe('65 s – 2 min');
  });

  it('collapses a free build to one $0 instead of $0 – $0.000', () => {
    const estimate = { lowUsd: 0, highUsd: 0, lowSec: 20, highSec: 40, currency: 'USD' };
    expect(formatUsdRange(estimate)).toBe('$0');
  });
});

function input(patch: Partial<BuildPreflightInput> = {}): BuildPreflightInput {
  return {
    script: '[TITLE: T]\nOne.\n[IMG: x]\nTwo.',
    sceneCount: 2,
    picturesReady: 2,
    autoFill: true,
    voice: { ready: true, detail: 'Edge voice ready' },
    pictureSource: 'auto',
    stockReady: true,
    aiImagesReady: true,
    freeDiskBytes: 10 * 1024 ** 3,
    requiredDiskBytes: 1 * 1024 ** 3,
    estimate: { lowUsd: 0.1, highUsd: 0.3, lowSec: 30, highSec: 80, currency: 'USD' },
    weakForLocalVideo: false,
    wantsLocalVideo: false,
    ...patch,
  };
}

describe('buildPreflight', () => {
  it('is ready when every check passes', () => {
    const result = buildPreflight(input());
    expect(result.ready).toBe(true);
    expect(result.blocking).toEqual([]);
    expect(result.checks.map((entry) => entry.id)).toEqual([
      'script',
      'voice',
      'pictures',
      'sources',
      'disk',
      'estimate',
    ]);
  });

  it('blocks a build with no scenes, no voice or no picture source', () => {
    const result = buildPreflight(
      input({
        script: '',
        sceneCount: 0,
        picturesReady: 0,
        voice: { ready: false, detail: '' },
        autoFill: false,
        stockReady: false,
        aiImagesReady: false,
      }),
    );
    expect(result.ready).toBe(false);
    expect(result.blocking).toEqual(expect.arrayContaining(['script', 'voice', 'sources']));
    expect(result.checks.find((entry) => entry.id === 'script')?.fix).toBe('script');
    expect(result.checks.find((entry) => entry.id === 'voice')?.fix).toBe('voice');
    expect(result.checks.find((entry) => entry.id === 'sources')?.fix).toBe('models');
  });

  it('warns about pictures that will be auto-filled', () => {
    const result = buildPreflight(input({ picturesReady: 0, autoFill: true }));
    expect(result.ready).toBe(true);
    expect(result.checks.find((entry) => entry.id === 'pictures')?.status).toBe('warn');
    expect(result.warnings.join(' ')).toContain('generated during the build');
  });

  it('allows rendering supplied pictures without an image provider', () => {
    const result = buildPreflight(input({ stockReady: false, aiImagesReady: false }));
    expect(result.ready).toBe(true);
    expect(result.checks.find((entry) => entry.id === 'sources')?.status).toBe('pass');
  });

  it('blocks when the source cannot run and the disk is full', () => {
    const result = buildPreflight(
      input({
        pictureSource: 'ai',
        picturesReady: 0,
        aiImagesReady: false,
        freeDiskBytes: 100 * 1024 ** 2,
        requiredDiskBytes: 2 * 1024 ** 3,
      }),
    );
    expect(result.blocking).toEqual(expect.arrayContaining(['sources', 'disk']));
    expect(result.checks.find((entry) => entry.id === 'disk')?.detail).toContain('GB free');
  });

  it('warns when this PC cannot run local video', () => {
    const result = buildPreflight(input({ weakForLocalVideo: true, wantsLocalVideo: true }));
    expect(result.warnings).toContain('This PC is too weak for local video, using cloud or stills.');
  });
});

describe('placeholder', () => {
  it('generates a valid PNG with the requested size', () => {
    const png = placeholderPng(32, 18);
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(png.readUInt32BE(16)).toBe(32);
    expect(png.readUInt32BE(20)).toBe(18);
  });
});

describe('mapBuildProgress', () => {
  it('shows stages in order with a scene grid and a failure list', () => {
    const steps = [
      step('voice-0', 'done'),
      step('voice-1', 'done'),
      step('voice-2', 'failed', { error: 'voice offline' }),
      step('voice-3', 'pending'),
      step('picture-0', 'done'),
      step('picture-1', 'failed', { error: 'image refused' }),
      step('timeline', 'pending'),
      step('render', 'pending'),
      step('export', 'pending'),
    ];
    const result = mapBuildProgress({
      job: job('running', steps, { progress: 40 }),
      scenes,
      preview: false,
      now: 1_000 + 50_000,
    });

    expect(result.stages.map((entry) => entry.id)).toEqual([
      'voice',
      'pictures',
      'captions',
      'music',
      'render',
      'export',
    ]);
    expect(result.stages[0]).toMatchObject({ id: 'voice', state: 'failed', done: 2, total: 4 });
    expect(result.scenes[2].state).toBe('failed');
    expect(result.scenes[2].error).toBe('voice offline');
    expect(result.scenes[0].state).toBe('done');
    expect(result.etaSec).toBeGreaterThan(0);
    // A failed stage has no countdown of its own.
    expect(result.stages.find((entry) => entry.id === 'voice')?.etaSec).toBeNull();
  });

  it('marks scenes beyond the preview as skipped', () => {
    const steps = [step('voice-0', 'done'), step('voice-1', 'done'), step('voice-2', 'done'), step('picture-0', 'done')];
    const result = mapBuildProgress({
      job: job('running', steps, { progress: 50 }),
      scenes,
      preview: true,
      now: 2_000,
    });
    expect(result.scenes.map((entry) => entry.state)).toEqual(['done', 'done', 'done', 'skipped']);
  });

  it('reports a finished build with no ETA left', () => {
    const steps = [
      step('voice-0', 'done'),
      step('voice-1', 'done'),
      step('picture-0', 'done'),
      step('timeline', 'done'),
      step('render', 'done'),
      step('export', 'done'),
    ];
    const result = mapBuildProgress({
      job: job('done', steps, { progress: 100, finishedAt: 9_000 }),
      scenes: scenes.slice(0, 2),
      preview: false,
      now: 10_000,
    });
    expect(result.overall).toBe(100);
    expect(result.etaSec).toBe(0);
    expect(result.stages.every((entry) => entry.state === 'done')).toBe(true);
  });
});

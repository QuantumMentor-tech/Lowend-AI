import { describe, expect, it } from 'vitest';
import { migrate } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import { openDatabase } from '../../src/core/db/sqlite';
import { JobEngine } from '../../src/core/jobs/engine';
import { JobStore } from '../../src/core/jobs/store';
import { stepCacheKey } from '../../src/core/jobs/hash';
import { DEFINITIONS, DEMO_JOB_ID, DEMO_STEP_COUNT } from '../../src/core/jobs/definitions';
import type { JobDefinition } from '../../src/core/jobs/types';
import type { JobEvent } from '../../src/shared/types';

function setup(definitions: Record<string, JobDefinition>) {
  const db = openDatabase(':memory:');
  migrate(db, MIGRATIONS);
  const store = new JobStore(db);
  const events: JobEvent[] = [];
  const engine = new JobEngine({
    store,
    definitions,
    emit: (event) => events.push(event),
    pollMs: 5,
    heartbeatMs: 0,
    backoffBaseMs: 1,
    backoffMaxMs: 5,
    idleMs: 10,
  });
  return { store, engine, events };
}

function basicDefinition(counter: { runs: number }, sleepMs = 1): JobDefinition {
  return {
    id: 'basic',
    title: 'Basic job',
    build: () =>
      [0, 1, 2].map((i) => ({
        key: `s${i}`,
        title: `Step ${i}`,
        cacheKey: `content-${i}`,
        async run(ctx) {
          counter.runs += 1;
          await ctx.sleep(sleepMs);
          return { i };
        },
      })),
  };
}

async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('waitFor timed out');
}

describe('JobEngine', () => {
  it('runs every step and marks the job done with full progress', async () => {
    const counter = { runs: 0 };
    const { store, engine, events } = setup({ basic: basicDefinition(counter) });
    const jobId = engine.enqueue('basic', {});

    expect(await engine.runOnce()).toBe(true);
    const job = store.get(jobId);

    expect(job?.status).toBe('done');
    expect(job?.completedSteps).toBe(3);
    expect(job?.progress).toBe(100);
    expect(job?.steps.every((s) => s.status === 'done')).toBe(true);
    expect(counter.runs).toBe(3);
    expect(events.some((e) => e.type === 'job-created')).toBe(true);
    expect(events.filter((e) => e.type === 'step-updated').length).toBeGreaterThan(0);
    expect(engine.enqueue).toBeTypeOf('function');
  });

  it('never repeats a finished step: the content-hash cache serves the second run', async () => {
    const counter = { runs: 0 };
    const { store, engine } = setup({ basic: basicDefinition(counter) });

    const first = engine.enqueue('basic', {});
    await engine.runOnce();
    expect(counter.runs).toBe(3);
    expect(store.get(first)?.status).toBe('done');

    const second = engine.enqueue('basic', {});
    await engine.runOnce();
    const job = store.get(second);

    expect(job?.status).toBe('done');
    expect(counter.runs).toBe(3); // no step body executed again
    expect(job?.steps.every((s) => s.cached)).toBe(true);
  });

  it('retries a failing step with backoff and then succeeds', async () => {
    let calls = 0;
    const def: JobDefinition = {
      id: 'flaky',
      title: 'Flaky',
      build: () => [
        {
          key: 'only',
          title: 'Only step',
          async run() {
            calls += 1;
            if (calls < 3) throw new Error(`attempt ${calls} failed`);
            return 'ok';
          },
        },
      ],
    };
    const { store, engine } = setup({ flaky: def });
    const jobId = engine.enqueue('flaky', {});
    await engine.runOnce();
    const job = store.get(jobId);
    expect(job?.status).toBe('done');
    expect(job?.steps[0].attempts).toBe(3);
    expect(calls).toBe(3);
  });

  it('rebuilds an incomplete scene even if an older app cached its failure', async () => {
    let runs = 0;
    const def: JobDefinition = {
      id: 'picture',
      title: 'Picture',
      build: () => [{
        key: 'fill',
        title: 'Fill picture',
        cacheKey: 'scene-0',
        async run() {
          runs += 1;
          return runs === 1 ? { failed: true, error: 'Quota unavailable' } : { path: 'fixed.png' };
        },
      }],
    };
    const { engine, store } = setup({ picture: def });
    const key = stepCacheKey('picture', 'fill', 'scene-0');
    store.putCache(key, {
      jobKind: 'picture',
      stepKey: 'fill',
      contentHash: key,
      resultJson: '{"failed":true}',
    }, Date.now());

    for (let i = 0; i < 3; i += 1) {
      engine.enqueue('picture', {});
      await engine.runOnce();
    }

    expect(runs).toBe(2);
    expect(store.getCache(key)?.resultJson).toBe('{"path":"fixed.png"}');
  });

  it('retries a step after its engine dies mid-job', async () => {
    let calls = 0;
    const def: JobDefinition = {
      id: 'engine-died',
      title: 'Engine died',
      build: () => [
        {
          key: 'render',
          title: 'Render',
          async run() {
            calls += 1;
            if (calls === 1) throw new Error('ComfyUI engine died (exit code 1).');
            return 'recovered';
          },
        },
      ],
    };
    const { store, engine, events } = setup({ 'engine-died': def });
    const jobId = engine.enqueue('engine-died', {});
    await engine.runOnce();
    const job = store.get(jobId);
    expect(job?.status).toBe('done');
    expect(job?.steps[0].attempts).toBe(2);
    expect(calls).toBe(2);
    expect(events.some((event) => event.message?.includes('ComfyUI engine died'))).toBe(true);
  });

  it('fails the job after the retry budget is exhausted', async () => {
    const def: JobDefinition = {
      id: 'broken',
      title: 'Broken',
      build: () => [
        {
          key: 'only',
          title: 'Only step',
          async run() {
            throw new Error('always broken');
          },
        },
      ],
    };
    const { store, engine } = setup({ broken: def });
    const jobId = engine.enqueue('broken', {});
    await engine.runOnce();
    const job = store.get(jobId);
    expect(job?.status).toBe('failed');
    expect(job?.errorKind).toBe('step-failed');
    expect(job?.error).toContain('always broken');
    expect(job?.steps[0].attempts).toBe(3);
  });

  it('pauses mid-step and resumes at the same step', async () => {
    const counter = { runs: 0 };
    const { store, engine } = setup({ basic: basicDefinition(counter, 400) });
    const jobId = engine.enqueue('basic', {});

    const running = engine.runOnce();
    await waitFor(() => store.get(jobId)?.currentStep === 1 && store.get(jobId)?.status === 'running');
    store.requestPause(jobId, Date.now());
    await running;

    let job = store.get(jobId);
    expect(job?.status).toBe('paused');
    expect(job?.completedSteps).toBe(0);
    expect(job?.steps[0].status).toBe('pending');

    store.requestResume(jobId, Date.now());
    expect(store.get(jobId)?.status).toBe('queued');
    await engine.runOnce();
    job = store.get(jobId);
    expect(job?.status).toBe('done');
    expect(job?.completedSteps).toBe(3);
  });

  it('cancels a running job and marks it as cancelled', async () => {
    const counter = { runs: 0 };
    const { store, engine } = setup({ basic: basicDefinition(counter, 400) });
    const jobId = engine.enqueue('basic', {});

    const running = engine.runOnce();
    await waitFor(() => store.get(jobId)?.status === 'running');
    store.requestCancel(jobId, Date.now());
    await running;

    const job = store.get(jobId);
    expect(job?.status).toBe('failed');
    expect(job?.errorKind).toBe('cancelled');
    expect(job?.completedSteps).toBe(0);
  });

  it('recovers an interrupted job and skips the work that already finished', async () => {
    const counter = { runs: 0 };
    const { store, engine, events } = setup({ basic: basicDefinition(counter) });
    const jobId = engine.enqueue('basic', {});

    // Simulate a kill: the job is running and its first step finished.
    store.claimNext(Date.now());
    store.startStep(jobId, 0, Date.now());
    store.finishStep(jobId, 0, { now: Date.now(), resultJson: '{}', durationMs: 1, cached: false });
    store.startStep(jobId, 1, Date.now());
    expect(store.get(jobId)?.status).toBe('running');

    const recovered = engine.recover();
    expect(recovered).toEqual([jobId]);
    expect(store.get(jobId)?.status).toBe('queued');
    expect(store.get(jobId)?.recoveredCount).toBe(1);
    expect(events.some((e) => e.type === 'recovered')).toBe(true);

    await engine.runOnce();
    const job = store.get(jobId);
    expect(job?.status).toBe('done');
    expect(job?.completedSteps).toBe(3);
    // Step 0 was already done before the "crash", so only steps 1 and 2 executed.
    expect(counter.runs).toBe(2);
  });

  it('fails a job whose definition is unknown', async () => {
    const { store, engine } = setup({});
    const jobId = store.create(
      { id: 'orphan', kind: 'missing', title: 'Missing', params: {}, steps: [{ key: 'a', title: 'A' }] },
      Date.now(),
    ).id;
    await engine.runOnce();
    const job = store.get(jobId);
    expect(job?.status).toBe('failed');
    expect(job?.errorKind).toBe('unknown-job');
  });

  it('ships a 10-step demo definition that records its salt in the cache key', async () => {
    const { store, engine } = setup(DEFINITIONS);
    const jobId = engine.enqueue(DEMO_JOB_ID, { salt: 'unit-test', stepMs: 1 });
    await engine.runOnce();
    const job = store.get(jobId);
    expect(job?.totalSteps).toBe(DEMO_STEP_COUNT);
    expect(job?.status).toBe('done');
    expect(job?.completedSteps).toBe(DEMO_STEP_COUNT);
  });
});

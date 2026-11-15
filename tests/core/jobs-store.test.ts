import { beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import { openDatabase, type Db } from '../../src/core/db/sqlite';
import { JobStore } from '../../src/core/jobs/store';

function makeStore(): JobStore {
  const db: Db = openDatabase(':memory:');
  migrate(db, MIGRATIONS);
  return new JobStore(db);
}

const STEPS = [
  { key: 'a', title: 'Step A' },
  { key: 'b', title: 'Step B' },
];

describe('JobStore', () => {
  let store: JobStore;

  beforeEach(() => {
    store = makeStore();
  });

  it('creates a queued job with pending steps', () => {
    const job = store.create({ id: 'j1', kind: 'demo', title: 'Demo', params: { x: 1 }, steps: STEPS }, 1000);
    expect(job.status).toBe('queued');
    expect(job.totalSteps).toBe(2);
    expect(job.progress).toBe(0);
    expect(job.steps.map((s) => s.status)).toEqual(['pending', 'pending']);
    expect(job.params).toEqual({ x: 1 });
    expect(store.list()).toHaveLength(1);
  });

  it('claims the oldest queued job atomically and only once', () => {
    store.create({ id: 'j1', kind: 'demo', title: 'One', params: {}, steps: STEPS }, 1000);
    store.create({ id: 'j2', kind: 'demo', title: 'Two', params: {}, steps: STEPS }, 2000);
    const first = store.claimNext(3000);
    expect(first?.id).toBe('j1');
    const second = store.claimNext(3000);
    expect(second?.id).toBe('j2');
    expect(store.claimNext(3000)).toBeNull();
  });

  it('tracks per-step progress and completion', () => {
    store.create({ id: 'j1', kind: 'demo', title: 'Demo', params: {}, steps: STEPS }, 1000);
    store.claimNext(1500);
    store.startStep('j1', 0, 1600);
    expect(store.get('j1')?.steps[0].status).toBe('running');
    store.finishStep('j1', 0, { now: 1700, resultJson: '{"a":1}', durationMs: 100, cached: false });
    let job = store.get('j1');
    expect(job?.completedSteps).toBe(1);
    expect(job?.progress).toBe(50);
    store.finishStep('j1', 1, { now: 1800, resultJson: null, durationMs: 50, cached: false });
    job = store.get('j1');
    expect(job?.completedSteps).toBe(2);
    expect(job?.progress).toBe(100);
  });

  it('pauses a queued job immediately and resumes it', () => {
    store.create({ id: 'j1', kind: 'demo', title: 'Demo', params: {}, steps: STEPS }, 1000);
    store.requestPause('j1', 1100);
    expect(store.get('j1')?.status).toBe('paused');
    store.requestResume('j1', 1200);
    expect(store.get('j1')?.status).toBe('queued');
  });

  it('cancels a queued job and records the cancelled error kind', () => {
    store.create({ id: 'j1', kind: 'demo', title: 'Demo', params: {}, steps: STEPS }, 1000);
    store.requestCancel('j1', 1100);
    const job = store.get('j1');
    expect(job?.status).toBe('failed');
    expect(job?.errorKind).toBe('cancelled');
  });

  it('recovers orphaned running jobs and resets their running step', () => {
    store.create({ id: 'j1', kind: 'demo', title: 'Demo', params: {}, steps: STEPS }, 1000);
    store.claimNext(1100);
    store.startStep('j1', 0, 1200);
    const recovered = store.recoverInterrupted(5000);
    expect(recovered).toEqual(['j1']);
    const job = store.get('j1');
    expect(job?.status).toBe('queued');
    expect(job?.recoveredCount).toBe(1);
    expect(job?.steps[0].status).toBe('pending');
    expect(job?.steps[0].attempts).toBe(1);
    expect(store.recoverInterrupted(6000)).toEqual([]);
  });

  it('stores and reads cached step results', () => {
    expect(store.getCache('k1')).toBeNull();
    store.putCache('k1', { jobKind: 'demo', stepKey: 'a', contentHash: 'k1', resultJson: '{"v":1}' }, 1000);
    expect(store.getCache('k1')).toEqual({ resultJson: '{"v":1}' });
  });
});

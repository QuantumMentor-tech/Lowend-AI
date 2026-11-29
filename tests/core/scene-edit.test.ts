import { describe, expect, it } from 'vitest';
import { migrate } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import { openDatabase } from '../../src/core/db/sqlite';
import { SceneOverrideStore } from '../../src/core/scene-edit/overrides';
import { EditQueueStore } from '../../src/core/scene-edit/queue';
import { LOCKING_JOB_KINDS, canEditNow, lockMessage, projectLock } from '../../src/core/jobs/lock';
import { MAX_SCENE_OVERRIDE_SEC, MIN_SCENE_OVERRIDE_SEC } from '../../src/shared/scene-edit';
import type { JobInfo } from '../../src/shared/types';

function db() {
  const handle = openDatabase(':memory:');
  migrate(handle, MIGRATIONS);
  return handle;
}

function job(overrides: Partial<JobInfo> = {}): JobInfo {
  return {
    id: 'job-1',
    kind: 'render.build',
    title: 'Build',
    params: { projectId: 'p1' },
    status: 'running',
    totalSteps: 3,
    completedSteps: 0,
    currentStep: 0,
    attempts: 0,
    maxAttempts: 3,
    error: null,
    errorKind: null,
    pauseRequested: false,
    cancelRequested: false,
    recoveredCount: 0,
    createdAt: 1,
    updatedAt: 1,
    startedAt: 1,
    finishedAt: null,
    heartbeatAt: 1,
    ...overrides,
  } as JobInfo;
}

describe('scene overrides', () => {
  it('stores an image override and reads it back by scene', () => {
    const store = new SceneOverrideStore(db());
    store.put('p1', 0, { image: { provider: 'fal', model: 'flux/dev' } }, 10);
    expect(store.get('p1', 0)?.image).toEqual({ provider: 'fal', model: 'flux/dev' });
    expect(store.imageFor('p1', 0)).toEqual({ provider: 'fal', model: 'flux/dev' });
    expect(store.get('p1', 1)).toBeNull();
  });

  it('stores a voice override with its speed', () => {
    const store = new SceneOverrideStore(db());
    store.put('p1', 0, { voice: { provider: 'edge', voice: 'en-US-AriaNeural', speed: 1.25 } }, 10);
    expect(store.voiceFor('p1', 0)).toEqual({ provider: 'edge', voice: 'en-US-AriaNeural', speed: 1.25 });
  });

  it('clamps a hand-set duration into the allowed range', () => {
    const store = new SceneOverrideStore(db());
    store.put('p1', 0, { durationSec: 0.1 }, 10);
    expect(store.durationFor('p1', 0)).toBe(MIN_SCENE_OVERRIDE_SEC);
    store.put('p1', 1, { durationSec: 99999 }, 10);
    expect(store.durationFor('p1', 1)).toBe(MAX_SCENE_OVERRIDE_SEC);
    store.put('p1', 2, { durationSec: 3.14159 }, 10);
    expect(store.durationFor('p1', 2)).toBe(3.142);
    store.put('p1', 3, { durationSec: 0 }, 10);
    expect(store.durationFor('p1', 3)).toBeNull();
    store.put('p1', 4, { durationSec: Number.NaN }, 10);
    expect(store.durationFor('p1', 4)).toBeNull();
  });

  it('clears the row when every field is emptied', () => {
    const store = new SceneOverrideStore(db());
    store.put('p1', 0, { durationSec: 5 }, 10);
    expect(store.list('p1')).toHaveProperty('0');
    expect(store.put('p1', 0, {}, 11)).toBeNull();
    expect(store.get('p1', 0)).toBeNull();
    expect(store.list('p1')).toEqual({});
  });

  it('lists overrides keyed by scene index as a string, in order', () => {
    const store = new SceneOverrideStore(db());
    store.put('p1', 2, { durationSec: 2 }, 1);
    store.put('p1', 0, { durationSec: 4 }, 1);
    expect(Object.keys(store.list('p1'))).toEqual(['0', '2']);
  });

  it('removes one scene and clears the project', () => {
    const store = new SceneOverrideStore(db());
    store.put('p1', 0, { durationSec: 2 }, 1);
    store.put('p1', 1, { durationSec: 3 }, 1);
    store.remove('p1', 0);
    expect(store.list('p1')).toEqual({ 1: { image: null, voice: null, durationSec: 3 } });
    store.clear('p1');
    expect(store.list('p1')).toEqual({});
  });

  it('ignores a voice half-filled by a partial write', () => {
    const store = new SceneOverrideStore(db());
    const handle = db();
    const own = new SceneOverrideStore(handle);
    handle
      .prepare(
        'INSERT INTO scene_overrides (project_id, scene_idx, voice_provider, voice_id, updated_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run('p1', 0, 'edge', null, 1);
    expect(own.get('p1', 0)?.voice).toBeNull();
    expect(store.list('p2')).toEqual({});
  });
});

describe('edit queue', () => {
  it('enqueues edits in order and counts them', () => {
    const queue = new EditQueueStore(db());
    queue.enqueue({ projectId: 'p1', kind: 'override.set', sceneIdx: 0, label: 'first' }, 100);
    queue.enqueue({ projectId: 'p1', kind: 'override.set', sceneIdx: 1, label: 'second' }, 101);
    queue.enqueue({ projectId: 'p2', kind: 'override.clear', sceneIdx: null, label: 'other' }, 99);

    expect(queue.list('p1').map((edit) => edit.label)).toEqual(['first', 'second']);
    expect(queue.count('p1')).toBe(2);
    expect(queue.list('p2')[0].kind).toBe('override.clear');
  });

  it('keeps the payload of a set edit and survives a corrupt payload', () => {
    const queue = new EditQueueStore(db());
    const handle = db();
    const own = new EditQueueStore(handle);
    queue.enqueue(
      { projectId: 'p1', kind: 'override.set', sceneIdx: 0, override: { durationSec: 4 }, label: 'set' },
      1,
    );
    expect(queue.list('p1')[0].override).toEqual({ durationSec: 4 });

    handle
      .prepare(
        'INSERT INTO edit_queue (id, project_id, kind, scene_idx, payload, label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run('bad', 'p1', 'override.set', 1, 'not json', 'broken', 2);
    expect(own.list('p1').find((edit) => edit.id === 'bad')?.override).toBeNull();
  });

  it('flushes every edit in order and empties the queue', () => {
    const queue = new EditQueueStore(db());
    queue.enqueue({ projectId: 'p1', kind: 'override.set', sceneIdx: 0, label: 'a' }, 1);
    queue.enqueue({ projectId: 'p1', kind: 'override.set', sceneIdx: 1, label: 'b' }, 2);

    const applied: string[] = [];
    const result = queue.flush('p1', (edit) => applied.push(edit.label));
    expect(result).toEqual({ applied: 2, remaining: 0 });
    expect(applied).toEqual(['a', 'b']);
    expect(queue.count('p1')).toBe(0);
  });

  it('stops at the first failing edit and leaves the rest queued', () => {
    const queue = new EditQueueStore(db());
    queue.enqueue({ projectId: 'p1', kind: 'override.set', sceneIdx: 0, label: 'a' }, 1);
    queue.enqueue({ projectId: 'p1', kind: 'override.set', sceneIdx: 1, label: 'b' }, 2);
    queue.enqueue({ projectId: 'p1', kind: 'override.set', sceneIdx: 2, label: 'c' }, 3);

    const applied: string[] = [];
    const result = queue.flush('p1', (edit) => {
      if (edit.label === 'b') throw new Error('boom');
      applied.push(edit.label);
    });
    expect(applied).toEqual(['a']);
    expect(result).toEqual({ applied: 1, remaining: 2 });
    expect(queue.list('p1').map((edit) => edit.label)).toEqual(['b', 'c']);
  });

  it('removes one edit and resets a project', () => {
    const queue = new EditQueueStore(db());
    const first = queue.enqueue({ projectId: 'p1', kind: 'override.set', sceneIdx: 0, label: 'a' }, 1);
    queue.enqueue({ projectId: 'p1', kind: 'override.set', sceneIdx: 1, label: 'b' }, 2);
    queue.remove(first.id);
    expect(queue.list('p1').map((edit) => edit.label)).toEqual(['b']);
    queue.reset('p1');
    expect(queue.count('p1')).toBe(0);
  });
});

describe('project lock', () => {
  it('is free when no job owns the project', () => {
    expect(projectLock([], 'p1')).toEqual({ locked: false, jobId: null, kind: null, paused: false });
    expect(projectLock([job()], '')).toEqual({ locked: false, jobId: null, kind: null, paused: false });
  });

  it('locks on a running job and reports its kind', () => {
    const lock = projectLock([job({ id: 'j9', kind: 'visuals.fill' })], 'p1');
    expect(lock).toEqual({ locked: true, jobId: 'j9', kind: 'visuals.fill', paused: false });
    expect(canEditNow(lock)).toBe(false);
  });

  it('counts a paused job as still holding the snapshot', () => {
    const lock = projectLock([job({ id: 'j2', status: 'paused' })], 'p1');
    expect(lock).toEqual({ locked: true, jobId: 'j2', kind: 'render.build', paused: true });
    expect(lockMessage(lock)).toContain('paused');
  });

  it('prefers a running job over a paused one', () => {
    const lock = projectLock(
      [job({ id: 'paused', status: 'paused' }), job({ id: 'running', status: 'running' })],
      'p1',
    );
    expect(lock.jobId).toBe('running');
    expect(lock.paused).toBe(false);
  });

  it('ignores jobs of other projects and non-locking kinds', () => {
    expect(projectLock([job({ params: { projectId: 'p2' } })], 'p1').locked).toBe(false);
    expect(projectLock([job({ kind: 'batch.run' })], 'p1').locked).toBe(false);
    expect(projectLock([job({ kind: 'ai.script' })], 'p1').locked).toBe(false);
  });

  it('ignores finished jobs', () => {
    expect(projectLock([job({ status: 'done' })], 'p1').locked).toBe(false);
    expect(projectLock([job({ status: 'failed' })], 'p1').locked).toBe(false);
    expect(projectLock([job({ status: 'queued' })], 'p1').locked).toBe(false);
  });

  it('names the running job in the banner', () => {
    expect(lockMessage(projectLock([job({ kind: 'render.build' })], 'p1'))).toContain('A build is running');
    expect(lockMessage(projectLock([job({ kind: 'visuals.fill' })], 'p1'))).toContain('A picture fill is running');
    expect(lockMessage(projectLock([], 'p1'))).toBe('');
  });

  it('locks only for the job kinds that own a project', () => {
    expect(LOCKING_JOB_KINDS).toContain('render.build');
    expect(LOCKING_JOB_KINDS).toContain('visuals.fill');
    expect(LOCKING_JOB_KINDS).toContain('narration.render');
  });
});

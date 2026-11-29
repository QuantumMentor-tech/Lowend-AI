import { describe, expect, it, vi } from 'vitest';
import { migrate } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import { openDatabase } from '../../src/core/db/sqlite';
import { DEFAULT_BATCH_SETTINGS, MAX_BATCH_ITEMS, type BatchItem, type BatchRunSettings } from '../../src/shared/batch';
import type { VisualSettings } from '../../src/shared/visuals';
import type { ProviderRouter } from '../../src/core/providers/router';
import type { StepRunContext } from '../../src/core/jobs/types';
import {
  BatchStore,
  BATCH_JOB_ID,
  createBatchJob,
  estimateBatchItem,
  estimatedSceneCount,
  msUntilWindow,
  nextRunnable,
  parseBatchImport,
  parseClock,
  planBatch,
  splitCsvLine,
  withinWindow,
} from '../../src/core/batch';

type Draft = Omit<BatchItem, 'id' | 'status' | 'jobId' | 'error' | 'costUsd' | 'createdAt' | 'updatedAt'>;

const SETTINGS: BatchRunSettings = { ...DEFAULT_BATCH_SETTINGS, costCapUsd: 5 };
const VISUAL: VisualSettings = { pacing: 'fast', source: 'auto', aspect: '16:9', mood: 'calm' };

function draft(overrides: Partial<Draft> = {}): Draft {
  return {
    title: 'A topic',
    body: 'Tell a story about a lighthouse.',
    kind: 'topic',
    minutes: 5,
    tone: 'warm',
    facts: 'facts',
    format: 'story',
    ...overrides,
  };
}

function item(id: string, overrides: Partial<BatchItem> = {}): BatchItem {
  return {
    id,
    ...draft(),
    status: 'queued',
    jobId: null,
    error: null,
    costUsd: 0,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function store(): BatchStore {
  const db = openDatabase(':memory:');
  migrate(db, MIGRATIONS);
  return new BatchStore(db);
}

function router(quote: Record<string, number>): ProviderRouter {
  return {
    estimate: vi.fn((request: { kind: string }) => ({
      offering: null,
      available: quote[request.kind] !== undefined,
      estimate:
        quote[request.kind] === undefined ? null : { amount: quote[request.kind], currency: 'USD', breakdown: [] },
    })),
  } as unknown as ProviderRouter;
}

function ctx(overrides: Partial<StepRunContext> = {}): StepRunContext {
  return {
    jobId: 'j1',
    kind: BATCH_JOB_ID,
    index: 0,
    key: 'item-1',
    params: {},
    signal: new AbortController().signal,
    log: () => {},
    progress: () => {},
    sleep: async () => {},
    ...overrides,
  };
}

describe('batch import', () => {
  it('parses one idea per line and ignores separators', () => {
    const result = parseBatchImport({ format: 'txt', text: 'First idea\n---\nSecond idea\n\n' });
    expect(result.items).toEqual([
      draft({ title: 'First idea', body: 'First idea' }),
      draft({ title: 'Second idea', body: 'Second idea' }),
    ]);
    expect(result.issues).toEqual([]);
    expect(result.truncated).toBe(false);
  });

  it('splits quoted CSV cells and maps header aliases', () => {
    expect(splitCsvLine('a,"b, c","say ""hi"""')).toEqual(['a', 'b, c', 'say "hi"']);
    const result = parseBatchImport({
      format: 'csv',
      text:
        'topic,minutes,tone,format,facts\n"The lighthouse, told twice",8,warm,rhyme,fiction\n' +
        ',5,warm,story,facts\n',
    });
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      title: 'The lighthouse, told twice',
      body: 'The lighthouse, told twice',
      minutes: 8,
      tone: 'warm',
      format: 'rhyme',
      facts: 'fiction',
    });
    expect(result.issues[0]).toMatchObject({ row: 3, message: 'The row has neither a topic nor a title.' });
  });

  it('parses JSON lists and reports bad rows without throwing', () => {
    const result = parseBatchImport({
      format: 'json',
      text: JSON.stringify({
        items: [
          'A simple story',
          { name: 'Doodle', script: 'Draw a cat.', minutes: 0.25, kind: 'script', format: 'doodle' },
          { title: 'Empty' },
          12,
        ],
      }),
    });
    expect(result.items).toEqual([
      draft({ title: 'A simple story', body: 'A simple story' }),
      draft({ title: 'Doodle', body: 'Draw a cat.', kind: 'script', minutes: 0.5, format: 'doodle' }),
    ]);
    expect(result.issues.map((issue) => issue.row)).toEqual([3, 4]);
    expect(parseBatchImport({ format: 'json', text: 'nope' }).issues[0].message).toContain('Not valid JSON');
    expect(parseBatchImport({ format: 'json', text: '{}' }).issues[0].message).toContain('items');
  });

  it('reports empty input, caps the list, and validates defaults', () => {
    expect(parseBatchImport({ format: 'csv', text: '' }).issues[0].message).toBe('There is nothing to import.');
    const huge = Array.from({ length: MAX_BATCH_ITEMS + 2 }, (_, i) => 'Idea ' + i).join('\n');
    const result = parseBatchImport({ format: 'txt', text: huge });
    expect(result.items).toHaveLength(MAX_BATCH_ITEMS);
    expect(result.truncated).toBe(true);
    expect(result.issues[0].row).toBe(MAX_BATCH_ITEMS + 1);
    const noHeader = parseBatchImport({ format: 'csv', text: 'One\nTwo' });
    expect(noHeader.items.map((entry) => entry.title)).toEqual(['One', 'Two']);
  });
});

describe('batch planning', () => {
  it('walks the queue in order and stops at the hard cap', () => {
    const items = [item('a'), item('b'), item('c')];
    const plan = planBatch(
      items,
      { ...SETTINGS, costCapUsd: 1.5 },
      {
        estimate: (entry) => (entry.id === 'a' ? 1 : 0.75),
      },
    );
    expect(plan.entries.map((entry) => entry.action)).toEqual(['run', 'skip', 'skip']);
    expect(plan.runCount).toBe(1);
    expect(plan.skipCount).toBe(2);
    expect(plan.projectedUsd).toBe(1);
    expect(plan.capReached).toBe(true);
    expect(plan.warnings).toContain('The cap stops the queue partway; raise it to run the rest.');
    expect(plan.entries[1].reason).toContain('over the $1.50 cap.');
  });

  it('skips finished items without charging them and warns on a zero cap', () => {
    const items = [item('a', { status: 'done' }), item('b', { status: 'failed' }), item('c')];
    const plan = planBatch(items, { ...SETTINGS, costCapUsd: 0 }, { estimate: () => 1 });
    expect(plan.entries.map((entry) => entry.action)).toEqual(['skip', 'skip', 'skip']);
    expect(plan.projectedUsd).toBe(0);
    expect(plan.warnings).toContain('A cost cap of zero stops everything. Set a cap above zero to run the queue.');
    expect(plan.warnings).toContain('Nothing can run under the current cap.');
    expect(plan.entries[0].reason).toContain('(done)');
  });

  it('rounds estimates to cents and treats negative quotes as free', () => {
    const plan = planBatch([item('a')], SETTINGS, { estimate: () => -2 });
    expect(plan.entries[0].estimateUsd).toBe(0);
    expect(plan.entries[0].reason).toBe('No cost expected.');
  });

  it('parses clock times and handles ordinary, empty and overnight windows', () => {
    expect(parseClock('7:05')).toBe(425);
    expect(parseClock('23:00')).toBe(1380);
    expect(parseClock('24:00')).toBeNull();
    expect(parseClock('not a time')).toBeNull();
    const at = (hour: number) => new Date(2026, 0, 1, hour);
    expect(withinWindow({ ...SETTINGS, startAt: '', stopAt: '' }, at(3))).toBe(true);
    expect(withinWindow({ ...SETTINGS, startAt: '09:00', stopAt: '17:00' }, at(10))).toBe(true);
    expect(withinWindow({ ...SETTINGS, startAt: '09:00', stopAt: '17:00' }, at(18))).toBe(false);
    expect(withinWindow({ ...SETTINGS, startAt: '23:00', stopAt: '06:00' }, at(2))).toBe(true);
    expect(withinWindow({ ...SETTINGS, startAt: '23:00', stopAt: '06:00' }, at(12))).toBe(false);
    expect(withinWindow({ ...SETTINGS, startAt: '09:00', stopAt: '09:00' }, at(12))).toBe(true);
    expect(withinWindow({ ...SETTINGS, startAt: '09:00' }, at(8))).toBe(false);
    expect(withinWindow({ ...SETTINGS, stopAt: '09:00' }, at(8))).toBe(true);
  });

  it('computes the wait until the next window without overshooting', () => {
    const now = new Date(2026, 0, 1, 22, 30);
    expect(msUntilWindow(SETTINGS, now)).toBe(0);
    expect(msUntilWindow({ ...SETTINGS, startAt: '23:00' }, now)).toBe(30 * 60_000);
    expect(msUntilWindow({ ...SETTINGS, startAt: '20:00' }, now)).toBe(0);
    expect(msUntilWindow({ ...SETTINGS, startAt: 'nonsense' }, now)).toBe(0);
  });

  it('selects the first queued item the plan allows', () => {
    const items = [item('a'), item('b', { status: 'done' }), item('c')];
    const plan = planBatch(items, SETTINGS, { estimate: () => 0.5 });
    expect(nextRunnable(items, plan)?.id).toBe('a');
    for (const entry of plan.entries) entry.action = 'skip';
    expect(nextRunnable(items, plan)).toBeNull();
  });
});

describe('batch estimate', () => {
  it('derives scene counts from the item length', () => {
    expect(estimatedSceneCount(item('a', { minutes: 1 }))).toBe(5);
    expect(estimatedSceneCount(item('a', { minutes: 0.1 }))).toBe(3);
  });

  it('adds script, picture and narration quotes for a topic', () => {
    const result = estimateBatchItem(
      { router: router({ llm: 0.1, image: 0.02, tts: 0.4 }), visual: VISUAL },
      item('a', { minutes: 2, kind: 'topic' }),
    );
    const scenes = estimatedSceneCount(item('a', { minutes: 2 }));
    expect(result).toBeCloseTo(0.1 + 0.02 * scenes + 0.4, 6);
  });

  it('does not charge for a script call when the body is already a script', () => {
    const expected = 0.02 * estimatedSceneCount(item('a', { minutes: 2 })) + 0.4;
    expect(
      estimateBatchItem(
        { router: router({ llm: 0.1, image: 0.02, tts: 0.4 }), visual: VISUAL },
        item('a', { minutes: 2, kind: 'script' }),
      ),
    ).toBeCloseTo(expected, 6);
  });

  it('treats unpriced parts as zero', () => {
    expect(estimateBatchItem({ router: router({ image: 0.02 }), visual: VISUAL }, item('a'))).toBeGreaterThan(0);
    expect(estimateBatchItem({ router: router({}), visual: VISUAL }, item('a'))).toBe(0);
  });
});

describe('batch runner', () => {
  it('builds one cached step per runnable item and skips finished ones', () => {
    const events: string[] = [];
    const job = createBatchJob({
      estimate: () => 0.5,
      runItem: async () => ({ costUsd: 0.25 }),
      onItem: (entry, phase) => events.push(entry.id + ':' + phase),
      settings: SETTINGS,
    });
    const steps = job.build({ items: [item('a', { title: 'First' }), item('b', { status: 'done' })] });
    expect(job.id).toBe(BATCH_JOB_ID);
    expect(steps.map((step) => step.key)).toEqual(['item-a']);
    expect(steps[0].title).toBe('First');
    expect(steps[0].cacheKey).toContain('"id":"a"');
  });

  it('throws for an empty queue', () => {
    const job = createBatchJob({ estimate: () => 0, runItem: async () => ({ costUsd: 0 }), settings: SETTINGS });
    expect(() => job.build({ items: [] })).toThrow('The batch queue is empty.');
  });

  it('reports real spend and converts a failure into a thrown step error', async () => {
    const events: string[] = [];
    const logs: string[] = [];
    const job = createBatchJob({
      estimate: () => 0.5,
      runItem: async (entry) => {
        if (entry.id === 'b') throw new Error('provider down');
        return { costUsd: 0.75, note: 'done well' };
      },
      onItem: (entry, phase, detail) => events.push(entry.id + ':' + phase + ':' + (detail?.error ?? '')),
      settings: SETTINGS,
    });
    const steps = job.build({ items: [item('a'), item('b')] });
    await expect(steps[0].run(ctx({ key: 'item-a', log: (message) => logs.push(message) }))).resolves.toEqual({
      costUsd: 0.75,
      note: 'done well',
    });
    expect(logs[0]).toContain('$0.75');
    await expect(steps[1].run(ctx({ key: 'item-b' }))).rejects.toThrow('provider down');
    expect(events).toEqual(['a:start:', 'a:done:', 'b:start:', 'b:failed:provider down']);
  });

  it('uses settings passed in the job params over the defaults', () => {
    const job = createBatchJob({
      estimate: (entry) => (entry.id === 'a' ? 3 : 0),
      runItem: async () => ({ costUsd: 0 }),
      settings: SETTINGS,
    });
    const steps = job.build({ items: [item('a'), item('b')], settings: { ...SETTINGS, costCapUsd: 2 } });
    expect(steps).toHaveLength(0);
  });
});

describe('batch store', () => {
  it('replaces the queue, updates items and records spend', () => {
    const db = store();
    const items = db.replace([draft({ title: 'One' }), draft({ title: 'Two', minutes: 2 })], 10);
    expect(items.map((entry) => entry.status)).toEqual(['queued', 'queued']);
    expect(db.list().map((entry) => entry.title)).toEqual(['One', 'Two']);
    db.update(items[0].id, { status: 'done', costUsd: 1.25 });
    expect(db.list()[0]).toMatchObject({ status: 'done', costUsd: 1.25 });
    expect(db.spent()).toBe(1.25);
    db.remove(items[0].id);
    expect(db.list()).toHaveLength(1);
    db.clear();
    expect(db.list()).toEqual([]);
  });

  it('normalises invalid stored values to safe defaults', () => {
    const db = store();
    const items = db.replace([draft({ title: 'Odd', kind: 'script', facts: 'fiction', format: 'trailer' })]);
    expect(items[0]).toMatchObject({ kind: 'script', facts: 'fiction', format: 'trailer' });
    db.update(items[0].id, { status: 'nonsense' as BatchItem['status'] });
    expect(db.list()[0].status).toBe('queued');
  });

  it('saves and validates run settings, and tracks the running flag', () => {
    const db = store();
    expect(db.settings()).toEqual(SETTINGS);
    const saved = db.saveSettings({ costCapUsd: 12, startAt: '23:00', stopAt: '06:00', maxConsecutiveFailures: 5 });
    expect(saved).toMatchObject({ costCapUsd: 12, startAt: '23:00', stopAt: '06:00', maxConsecutiveFailures: 5 });
    expect(db.settings()).toEqual(saved);
    db.setRunning(true);
    expect(db.running()).toBe(true);
    expect(db.state()).toMatchObject({ settings: saved, running: true, spentUsd: 0 });
    db.setRunning(false);
    expect(db.running()).toBe(false);
  });

  it('ignores corrupt settings rows', () => {
    const db = store();
    const sql = (db as unknown as { db: { prepare(sql: string): { run(...args: unknown[]): unknown } } }).db;
    sql.prepare('INSERT INTO batch_state (id, settings, running, updated_at) VALUES (1, ?, 0, ?)').run('not json', 1);
    expect(db.settings()).toEqual(SETTINGS);
  });
});

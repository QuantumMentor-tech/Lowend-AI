import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../../src/core/db/sqlite';
import { migrate } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import { ModelQueueStore } from '../../src/core/models/queue';

let db: Db | null = null;

function store(): ModelQueueStore {
  db = openDatabase(':memory:');
  migrate(db, MIGRATIONS);
  return new ModelQueueStore(db);
}

afterEach(() => {
  db?.close();
  db = null;
});

describe('persisted model queue', () => {
  it('drains in insertion order and recovers active work after a crash', () => {
    const queue = store();
    queue.enqueue('a', 'C:/models');
    queue.enqueue('b', 'C:/models');
    expect(queue.next()?.itemId).toBe('a');
    queue.setStatus('a', 'downloading');
    queue.recover();
    expect(queue.get('a')?.status).toBe('queued');
    expect(queue.next()?.itemId).toBe('a');
    queue.setStatus('a', 'installed');
    expect(queue.next()?.itemId).toBe('b');
  });

  it('re-queues an existing item at the back instead of duplicating it', () => {
    const queue = store();
    queue.enqueue('a', 'C:/one');
    queue.enqueue('b', 'C:/two');
    queue.setStatus('a', 'canceled');
    queue.enqueue('a', 'C:/three');
    const rows = queue.list();
    expect(rows.filter((row) => row.itemId === 'a')).toHaveLength(1);
    expect(queue.next()?.itemId).toBe('b');
    expect(queue.get('a')?.folder).toBe('C:/three');
  });

  it('does not hand out paused, failed or installed items', () => {
    const queue = store();
    queue.enqueue('a', 'C:/models');
    queue.setStatus('a', 'paused');
    expect(queue.next()).toBeNull();
    queue.setStatus('a', 'queued');
    expect(queue.next()?.itemId).toBe('a');
    queue.setStatus('a', 'failed', 'boom');
    expect(queue.next()).toBeNull();
    expect(queue.get('a')?.error).toBe('boom');
  });
});

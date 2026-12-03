import type { Db } from '../db/sqlite';

export type ModelQueueStatus =
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'verifying'
  | 'installed'
  | 'failed'
  | 'canceled';

export interface ModelQueueEntry {
  itemId: string;
  status: ModelQueueStatus;
  position: number;
  folder: string;
  error?: string;
}

interface Row {
  item_id: string;
  status: ModelQueueStatus;
  position: number;
  folder: string | null;
  error: string | null;
}

export class ModelQueueStore {
  constructor(private readonly db: Db) {}

  private map(row: Row): ModelQueueEntry {
    return {
      itemId: row.item_id,
      status: row.status,
      position: row.position,
      folder: row.folder ?? '',
      error: row.error ?? undefined,
    };
  }

  enqueue(itemId: string, folder: string): ModelQueueEntry {
    const now = Date.now();
    const next = this.db.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS n FROM model_queue').get() as {
      n: number;
    };
    this.db
      .prepare(
        `INSERT INTO model_queue (item_id, status, position, folder, error, created_at, updated_at)
         VALUES (?, 'queued', ?, ?, NULL, ?, ?)
         ON CONFLICT(item_id) DO UPDATE SET
           status = 'queued', position = excluded.position, folder = excluded.folder,
           error = NULL, updated_at = excluded.updated_at`,
      )
      .run(itemId, next.n, folder, now, now);
    return this.get(itemId) as ModelQueueEntry;
  }

  get(itemId: string): ModelQueueEntry | null {
    const row = this.db.prepare('SELECT * FROM model_queue WHERE item_id = ?').get(itemId) as Row | undefined;
    return row ? this.map(row) : null;
  }

  next(): ModelQueueEntry | null {
    const row = this.db
      .prepare("SELECT * FROM model_queue WHERE status = 'queued' ORDER BY position ASC LIMIT 1")
      .get() as Row | undefined;
    return row ? this.map(row) : null;
  }

  setStatus(itemId: string, status: ModelQueueStatus, error?: string): void {
    this.db
      .prepare('UPDATE model_queue SET status = ?, error = ?, updated_at = ? WHERE item_id = ?')
      .run(status, error ?? null, Date.now(), itemId);
  }

  list(): ModelQueueEntry[] {
    const rows = this.db.prepare('SELECT * FROM model_queue ORDER BY position ASC').all() as unknown as Row[];
    return rows.map((row) => this.map(row));
  }

  remove(itemId: string): void {
    this.db.prepare('DELETE FROM model_queue WHERE item_id = ?').run(itemId);
  }

  /** Active downloads become queued after a crash/restart; .part files resume. */
  recover(): void {
    this.db
      .prepare(
        "UPDATE model_queue SET status = 'queued', error = NULL, updated_at = ? WHERE status IN ('downloading','verifying')",
      )
      .run(Date.now());
  }
}

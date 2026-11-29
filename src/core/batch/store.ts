// Durable batch queue + its run settings. One row per item, one row of state, so
// closing the app overnight never loses the queue or the cap.
import type { Db } from '../db/sqlite';
import { transaction } from '../db/sqlite';
import type { BatchItem, BatchItemStatus, BatchRunSettings, BatchState } from '../../shared/batch';
import { DEFAULT_BATCH_SETTINGS } from '../../shared/batch';

interface ItemRow {
  id: string;
  position: number;
  title: string;
  body: string;
  kind: string;
  minutes: number;
  tone: string;
  facts: string;
  format: string;
  status: string;
  job_id: string | null;
  error: string | null;
  cost_usd: number;
  created_at: number;
  updated_at: number;
}

const STATUSES: readonly BatchItemStatus[] = ['queued', 'running', 'done', 'failed', 'skipped'];

function toStatus(value: string): BatchItemStatus {
  return (STATUSES as readonly string[]).includes(value) ? (value as BatchItemStatus) : 'queued';
}

function toItem(row: ItemRow): BatchItem {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    kind: row.kind === 'script' ? 'script' : 'topic',
    minutes: row.minutes,
    tone: row.tone,
    facts: row.facts === 'fiction' ? 'fiction' : 'facts',
    format: row.format === 'rhyme' || row.format === 'doodle' || row.format === 'trailer' ? row.format : 'story',
    status: toStatus(row.status),
    jobId: row.job_id,
    error: row.error,
    costUsd: row.cost_usd,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parseSettings(raw: string | null): BatchRunSettings {
  if (!raw) return { ...DEFAULT_BATCH_SETTINGS };
  try {
    const value = JSON.parse(raw) as Partial<BatchRunSettings>;
    return {
      costCapUsd:
        typeof value.costCapUsd === 'number' && Number.isFinite(value.costCapUsd) && value.costCapUsd >= 0
          ? value.costCapUsd
          : DEFAULT_BATCH_SETTINGS.costCapUsd,
      startAt: typeof value.startAt === 'string' ? value.startAt : '',
      stopAt: typeof value.stopAt === 'string' ? value.stopAt : '',
      maxConsecutiveFailures:
        typeof value.maxConsecutiveFailures === 'number' && value.maxConsecutiveFailures >= 1
          ? Math.round(value.maxConsecutiveFailures)
          : DEFAULT_BATCH_SETTINGS.maxConsecutiveFailures,
    };
  } catch {
    return { ...DEFAULT_BATCH_SETTINGS };
  }
}

export class BatchStore {
  constructor(private readonly db: Db) {}

  list(): BatchItem[] {
    const rows = this.db
      .prepare('SELECT * FROM batch_items ORDER BY position ASC, created_at ASC')
      .all() as unknown as ItemRow[];
    return rows.map(toItem);
  }

  /** Replace the whole queue (an import is a fresh plan, not an append). */
  replace(
    items: Omit<BatchItem, 'id' | 'status' | 'jobId' | 'error' | 'costUsd' | 'createdAt' | 'updatedAt'>[],
    now = Date.now(),
  ): BatchItem[] {
    transaction(this.db, () => {
      this.db.prepare('DELETE FROM batch_items').run();
      const stmt = this.db.prepare(
        'INSERT INTO batch_items (id, position, title, body, kind, minutes, tone, facts, format, status, job_id,' +
          ' error, cost_usd, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, 0, ?, ?)',
      );
      items.forEach((item, index) => {
        stmt.run(
          globalThis.crypto.randomUUID(),
          index,
          item.title,
          item.body,
          item.kind,
          item.minutes,
          item.tone,
          item.facts,
          item.format,
          'queued',
          now,
          now,
        );
      });
    });
    return this.list();
  }

  update(
    id: string,
    patch: {
      status?: BatchItemStatus;
      jobId?: string | null;
      error?: string | null;
      costUsd?: number;
    },
    now = Date.now(),
  ): void {
    const current = this.db.prepare('SELECT * FROM batch_items WHERE id = ?').get(id) as unknown as ItemRow | undefined;
    if (!current) return;
    this.db
      .prepare('UPDATE batch_items SET status = ?, job_id = ?, error = ?, cost_usd = ?, updated_at = ? WHERE id = ?')
      .run(
        patch.status ?? toStatus(current.status),
        patch.jobId === undefined ? current.job_id : patch.jobId,
        patch.error === undefined ? current.error : patch.error,
        patch.costUsd === undefined ? current.cost_usd : patch.costUsd,
        now,
        id,
      );
  }

  remove(id: string): void {
    this.db.prepare('DELETE FROM batch_items WHERE id = ?').run(id);
  }

  clear(): void {
    this.db.prepare('DELETE FROM batch_items').run();
  }

  /** Spend actually recorded for finished items. */
  spent(): number {
    const row = this.db
      .prepare("SELECT COALESCE(SUM(cost_usd), 0) AS total FROM batch_items WHERE status IN ('done', 'failed')")
      .get() as { total: number };
    return Math.round((row?.total ?? 0) * 1e6) / 1e6;
  }

  settings(): BatchRunSettings {
    const row = this.db.prepare('SELECT settings FROM batch_state WHERE id = 1').get() as
      { settings: string } | undefined;
    return parseSettings(row?.settings ?? null);
  }

  saveSettings(patch: Partial<BatchRunSettings>, now = Date.now()): BatchRunSettings {
    const next = { ...this.settings(), ...patch };
    this.db
      .prepare(
        'INSERT INTO batch_state (id, settings, running, updated_at) VALUES (1, ?, 0, ?)' +
          ' ON CONFLICT(id) DO UPDATE SET settings = excluded.settings, updated_at = excluded.updated_at',
      )
      .run(JSON.stringify(next), now);
    return next;
  }

  running(): boolean {
    const row = this.db.prepare('SELECT running FROM batch_state WHERE id = 1').get() as
      { running: number } | undefined;
    return row?.running === 1;
  }

  setRunning(running: boolean, now = Date.now()): void {
    this.db
      .prepare(
        'INSERT INTO batch_state (id, settings, running, updated_at) VALUES (1, ?, ?, ?)' +
          ' ON CONFLICT(id) DO UPDATE SET running = excluded.running, updated_at = excluded.updated_at',
      )
      .run(JSON.stringify(this.settings()), running ? 1 : 0, now);
  }

  state(): BatchState {
    const items = this.list();
    return {
      items,
      settings: this.settings(),
      spentUsd: this.spent(),
      running: this.running(),
      updatedAt: Date.now(),
    };
  }
}

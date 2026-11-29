// The edit queue. While a build holds the project lock, an edit is recorded
// here instead of being written into the snapshot the running job already took.
// The queue is durable, so closing the app mid-build does not lose the edit.
import type { Db } from '../db/sqlite';
import { transaction } from '../db/sqlite';
import type { SceneOverride } from '../../shared/scene-edit';

export type QueuedEditKind = 'override.set' | 'override.clear';

export interface QueuedEditRow {
  id: string;
  projectId: string;
  kind: QueuedEditKind;
  sceneIdx: number | null;
  override: SceneOverride | null;
  label: string;
  createdAt: number;
}

interface RawRow {
  id: string;
  project_id: string;
  kind: string;
  scene_idx: number | null;
  payload: string;
  label: string;
  created_at: number;
}

function toEdit(row: RawRow): QueuedEditRow {
  let override: SceneOverride | null = null;
  try {
    const parsed = JSON.parse(row.payload) as { override?: SceneOverride };
    override = parsed?.override ?? null;
  } catch {
    override = null;
  }
  return {
    id: row.id,
    projectId: row.project_id,
    kind: row.kind === 'override.clear' ? 'override.clear' : 'override.set',
    sceneIdx: row.scene_idx,
    override,
    label: row.label,
    createdAt: row.created_at,
  };
}

export class EditQueueStore {
  constructor(private readonly db: Db) {}

  enqueue(
    input: {
      id?: string;
      projectId: string;
      kind: QueuedEditKind;
      sceneIdx: number | null;
      override?: SceneOverride | null;
      label: string;
    },
    now = Date.now(),
  ): QueuedEditRow {
    const id = input.id ?? globalThis.crypto.randomUUID();
    this.db
      .prepare(
        'INSERT INTO edit_queue (id, project_id, kind, scene_idx, payload, label, created_at)' +
          ' VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        id,
        input.projectId,
        input.kind,
        input.sceneIdx,
        JSON.stringify({ override: input.override ?? null }),
        input.label,
        now,
      );
    return {
      id,
      projectId: input.projectId,
      kind: input.kind,
      sceneIdx: input.sceneIdx,
      override: input.override ?? null,
      label: input.label,
      createdAt: now,
    };
  }

  list(projectId: string): QueuedEditRow[] {
    const rows = this.db
      .prepare('SELECT * FROM edit_queue WHERE project_id = ? ORDER BY created_at ASC, rowid ASC')
      .all(projectId) as unknown as RawRow[];
    return rows.map(toEdit);
  }

  count(projectId: string): number {
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM edit_queue WHERE project_id = ?').get(projectId) as {
      n: number;
    };
    return row?.n ?? 0;
  }

  remove(id: string): void {
    this.db.prepare('DELETE FROM edit_queue WHERE id = ?').run(id);
  }

  clear(projectId: string): void {
    this.db.prepare('DELETE FROM edit_queue WHERE project_id = ?').run(projectId);
  }

  /**
   * Apply every queued edit in order and remove it. If an applier throws, the
   * remaining edits stay queued so nothing is silently dropped.
   */
  flush(projectId: string, apply: (edit: QueuedEditRow) => void): { applied: number; remaining: number } {
    const edits = this.list(projectId);
    let applied = 0;
    for (const edit of edits) {
      try {
        apply(edit);
        this.remove(edit.id);
        applied += 1;
      } catch {
        break;
      }
    }
    return { applied, remaining: this.count(projectId) };
  }

  /** Drop the queue for a project, in one transaction (project reset). */
  reset(projectId: string): void {
    transaction(this.db, () => this.clear(projectId));
  }
}

// Durable record of finished renders: which project made which file, and
// whether it was a preview, so the UI can offer "open the last video".
import type { Db } from '../db/sqlite';

export interface RenderRecord {
  id: string;
  projectId: string;
  mp4Path: string;
  srtPath: string;
  durationSec: number;
  encoder: string;
  preview: boolean;
  createdAt: number;
}

interface RenderRow {
  id: string;
  project_id: string;
  mp4_path: string;
  srt_path: string;
  duration_sec: number;
  encoder: string;
  preview: number;
  created_at: number;
}

function toRecord(row: RenderRow): RenderRecord {
  return {
    id: row.id,
    projectId: row.project_id,
    mp4Path: row.mp4_path,
    srtPath: row.srt_path,
    durationSec: row.duration_sec,
    encoder: row.encoder,
    preview: row.preview === 1,
    createdAt: row.created_at,
  };
}

export class RenderStore {
  constructor(private readonly db: Db) {}

  save(record: RenderRecord): void {
    this.db
      .prepare(
        'INSERT INTO renders (id, project_id, mp4_path, srt_path, duration_sec, encoder, preview, created_at)' +
          ' VALUES (?, ?, ?, ?, ?, ?, ?, ?)' +
          ' ON CONFLICT(id) DO UPDATE SET mp4_path = excluded.mp4_path, srt_path = excluded.srt_path,' +
          '   duration_sec = excluded.duration_sec, encoder = excluded.encoder, preview = excluded.preview,' +
          '   created_at = excluded.created_at',
      )
      .run(
        record.id,
        record.projectId,
        record.mp4Path,
        record.srtPath,
        record.durationSec,
        record.encoder,
        record.preview ? 1 : 0,
        record.createdAt,
      );
  }

  list(projectId: string): RenderRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM renders WHERE project_id = ? ORDER BY created_at DESC')
      .all(projectId) as unknown as RenderRow[];
    return rows.map(toRecord);
  }

  /** Most recent render for a project (preview builds included). */
  latest(projectId: string): RenderRecord | null {
    const row = this.db
      .prepare('SELECT * FROM renders WHERE project_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(projectId) as unknown as RenderRow | undefined;
    return row ? toRecord(row) : null;
  }
}

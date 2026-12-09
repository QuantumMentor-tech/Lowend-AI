// Durable record of finished builds: which project made which file, in which
// mode, what it cost and which scenes fell back to a placeholder.
import type { Db } from '../db/sqlite';
import type { BuildMode } from '../../shared/build';
import type { RenderSummary } from '../../shared/timeline';

export type RenderRecord = RenderSummary;

interface RenderRow {
  id: string;
  project_id: string;
  mp4_path: string;
  srt_path: string;
  duration_sec: number;
  encoder: string;
  preview: number;
  created_at: number;
  mode: string | null;
  file_size_bytes: number | null;
  actual_usd: number | null;
  estimate_low_usd: number | null;
  estimate_high_usd: number | null;
  failed_scenes: string | null;
}

function parseFailed(raw: string | null): number[] {
  if (!raw) return [];
  try {
    const value = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((entry): entry is number => typeof entry === 'number') : [];
  } catch {
    return [];
  }
}

function toRecord(row: RenderRow): RenderRecord {
  const mode = (row.mode as BuildMode | null) ?? (row.preview === 1 ? 'preview' : 'full');
  return {
    id: row.id,
    projectId: row.project_id,
    mp4Path: row.mp4_path,
    srtPath: row.srt_path,
    durationSec: row.duration_sec,
    encoder: row.encoder,
    preview: row.preview === 1,
    createdAt: row.created_at,
    mode,
    fileSizeBytes: row.file_size_bytes ?? 0,
    actualUsd: row.actual_usd ?? 0,
    estimateLowUsd: row.estimate_low_usd ?? 0,
    estimateHighUsd: row.estimate_high_usd ?? 0,
    failedScenes: parseFailed(row.failed_scenes),
  };
}

export class RenderStore {
  constructor(private readonly db: Db) {}

  save(record: RenderRecord): void {
    this.db
      .prepare(
        'INSERT INTO renders (id, project_id, mp4_path, srt_path, duration_sec, encoder, preview, created_at,' +
          ' mode, file_size_bytes, actual_usd, estimate_low_usd, estimate_high_usd, failed_scenes)' +
          ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)' +
          ' ON CONFLICT(id) DO UPDATE SET mp4_path = excluded.mp4_path, srt_path = excluded.srt_path,' +
          '   duration_sec = excluded.duration_sec, encoder = excluded.encoder, preview = excluded.preview,' +
          '   created_at = excluded.created_at, mode = excluded.mode,' +
          '   file_size_bytes = excluded.file_size_bytes, actual_usd = excluded.actual_usd,' +
          '   estimate_low_usd = excluded.estimate_low_usd, estimate_high_usd = excluded.estimate_high_usd,' +
          '   failed_scenes = excluded.failed_scenes',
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
        record.mode ?? (record.preview ? 'preview' : 'full'),
        record.fileSizeBytes ?? 0,
        record.actualUsd ?? 0,
        record.estimateLowUsd ?? 0,
        record.estimateHighUsd ?? 0,
        JSON.stringify(record.failedScenes ?? []),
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

// Learned render speed for this machine: output seconds per wall second.
// Used for an honest ETA on the next build.
import type { Db } from '../db/sqlite';

export interface RenderStatInput {
  machine: string;
  width: number;
  height: number;
  encoder: string;
  outputSeconds: number;
  wallSeconds: number;
  now: number;
}

export class RenderStatsStore {
  constructor(private readonly db: Db) {}

  record(stat: RenderStatInput): void {
    if (stat.wallSeconds <= 0 || stat.outputSeconds <= 0) return;
    this.db
      .prepare(
        'INSERT INTO render_stats (machine, width, height, encoder, output_seconds, wall_seconds, created_at)' +
          ' VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(stat.machine, stat.width, stat.height, stat.encoder, stat.outputSeconds, stat.wallSeconds, stat.now);
  }

  /** Average throughput of the last few renders at this size, or null. */
  throughput(machine: string, width: number, height: number): number | null {
    const rows = this.db
      .prepare(
        'SELECT output_seconds, wall_seconds FROM render_stats WHERE machine = ? AND width = ? AND height = ?' +
          ' ORDER BY created_at DESC LIMIT 5',
      )
      .all(machine, width, height) as unknown as { output_seconds: number; wall_seconds: number }[];
    if (rows.length === 0) return null;
    const output = rows.reduce((n, row) => n + row.output_seconds, 0);
    const wall = rows.reduce((n, row) => n + row.wall_seconds, 0);
    return wall > 0 ? output / wall : null;
  }
}

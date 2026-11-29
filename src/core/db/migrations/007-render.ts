import type { Migration } from '../migrate';

export const migration007: Migration = {
  version: 7,
  name: 'render',
  up(db) {
    db.exec(`
      CREATE TABLE render_stats (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        machine TEXT NOT NULL,
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        encoder TEXT NOT NULL,
        output_seconds REAL NOT NULL,
        wall_seconds REAL NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE renders (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        mp4_path TEXT NOT NULL,
        srt_path TEXT NOT NULL,
        duration_sec REAL NOT NULL,
        encoder TEXT NOT NULL,
        preview INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
    `);
  },
};

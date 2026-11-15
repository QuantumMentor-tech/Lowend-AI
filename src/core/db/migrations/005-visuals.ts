import type { Migration } from '../migrate';

export const migration005: Migration = {
  version: 5,
  name: 'visuals',
  up(db) {
    db.exec(`
      CREATE TABLE visual_assets (
        project_id TEXT NOT NULL,
        group_index INTEGER NOT NULL,
        scene_idx INTEGER NOT NULL,
        path TEXT NOT NULL,
        source TEXT NOT NULL,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        license TEXT NOT NULL,
        source_url TEXT,
        prompt TEXT NOT NULL,
        prompt_hash TEXT NOT NULL,
        width INTEGER,
        height INTEGER,
        camera TEXT NOT NULL,
        variant TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (project_id, group_index)
      );

      CREATE TABLE visual_cache (
        prompt_hash TEXT PRIMARY KEY,
        path TEXT NOT NULL,
        source TEXT NOT NULL,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        license TEXT NOT NULL,
        source_url TEXT,
        width INTEGER,
        height INTEGER,
        created_at INTEGER NOT NULL
      );
    `);
  },
};

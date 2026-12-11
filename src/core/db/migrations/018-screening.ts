import type { Migration } from '../migrate';

export const migration018: Migration = {
  version: 18,
  name: 'screening-room',
  up(db) {
    db.exec(`
      CREATE TABLE screening_episodes (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        season_number INTEGER NOT NULL DEFAULT 1,
        episode_number INTEGER NOT NULL DEFAULT 1,
        title TEXT NOT NULL,
        approved INTEGER NOT NULL DEFAULT 0,
        approved_at INTEGER,
        model_id TEXT NOT NULL DEFAULT '',
        stitched_video_path TEXT,
        scenes_json TEXT NOT NULL DEFAULT '[]',
        timeline_json TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX screening_episodes_project ON screening_episodes (project_id, season_number, episode_number);
    `);
  },
};

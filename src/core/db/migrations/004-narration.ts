import type { Migration } from '../migrate';

export const migration004: Migration = {
  version: 4,
  name: 'narration',
  up(db) {
    db.exec(`
      CREATE TABLE scene_audio (
        project_id TEXT NOT NULL,
        scene_idx INTEGER NOT NULL,
        scene_path TEXT,
        duration_sec REAL NOT NULL DEFAULT 0,
        segments_json TEXT NOT NULL DEFAULT '[]',
        voice_mode TEXT NOT NULL DEFAULT 'one',
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (project_id, scene_idx)
      );

      CREATE TABLE captions (
        project_id TEXT PRIMARY KEY,
        srt_path TEXT NOT NULL,
        cue_count INTEGER NOT NULL DEFAULT 0,
        word_count INTEGER NOT NULL DEFAULT 0,
        words_json TEXT NOT NULL DEFAULT '[]',
        updated_at INTEGER NOT NULL
      );
    `);
  },
};

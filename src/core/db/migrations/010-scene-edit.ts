import type { Migration } from '../migrate';

export const migration010: Migration = {
  version: 10,
  name: 'scene-edit',
  up(db) {
    db.exec(`
      -- One shot per scene. A manual/preset row is a lock: the Auto Director
      -- never overwrites it.
      CREATE TABLE scene_shots (
        project_id TEXT NOT NULL,
        scene_idx INTEGER NOT NULL,
        size TEXT NOT NULL,
        angle TEXT NOT NULL,
        lens TEXT NOT NULL,
        light TEXT NOT NULL,
        motion TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'auto',
        reason TEXT NOT NULL DEFAULT '',
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (project_id, scene_idx)
      );

      -- Per-scene overrides: a different picture provider/model, a different
      -- voice, or a hand-set length. Kept apart from the script so editing one
      -- never rewrites the script.
      CREATE TABLE scene_overrides (
        project_id TEXT NOT NULL,
        scene_idx INTEGER NOT NULL,
        image_provider TEXT,
        image_model TEXT,
        voice_provider TEXT,
        voice_id TEXT,
        voice_speed REAL,
        duration_sec REAL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (project_id, scene_idx)
      );

      -- Edits made while a build holds the project lock. They are applied in
      -- order once the lock is released.
      CREATE TABLE edit_queue (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        scene_idx INTEGER,
        payload TEXT NOT NULL,
        label TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX idx_edit_queue_project ON edit_queue (project_id, created_at ASC);

      -- The saved music plan per project: chapter moods + SFX picks.
      CREATE TABLE music_plans (
        project_id TEXT PRIMARY KEY,
        plan TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
  },
};

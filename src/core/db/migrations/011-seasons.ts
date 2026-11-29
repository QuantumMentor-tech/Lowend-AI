import type { Migration } from '../migrate';

export const migration011: Migration = {
  version: 11,
  name: 'seasons',
  up(db) {
    db.exec(`
      CREATE TABLE seasons (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      -- Season-level cast: declared once, reused by every episode. The optional
      -- profile link points at the Character Studio profile that owns the sheets.
      CREATE TABLE season_cast (
        id TEXT PRIMARY KEY,
        season_id TEXT NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        voice_provider TEXT,
        voice_id TEXT,
        voice_speed REAL,
        profile_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE UNIQUE INDEX season_cast_name ON season_cast (season_id, lower(name));

      CREATE TABLE season_episodes (
        id TEXT PRIMARY KEY,
        season_id TEXT NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
        number INTEGER NOT NULL,
        title TEXT NOT NULL,
        script TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE UNIQUE INDEX season_episode_number ON season_episodes (season_id, number);

      -- Batch import queue for the overnight runner.
      CREATE TABLE batch_items (
        id TEXT PRIMARY KEY,
        position INTEGER NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        kind TEXT NOT NULL,
        minutes REAL NOT NULL,
        tone TEXT NOT NULL,
        facts TEXT NOT NULL,
        format TEXT NOT NULL,
        status TEXT NOT NULL,
        job_id TEXT,
        error TEXT,
        cost_usd REAL NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX idx_batch_items_position ON batch_items (position ASC);

      -- One row of run state: settings + whether the queue is running.
      CREATE TABLE batch_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        settings TEXT NOT NULL,
        running INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );
    `);
  },
};

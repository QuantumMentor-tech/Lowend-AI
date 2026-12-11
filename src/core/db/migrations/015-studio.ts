import type { Migration } from '../migrate';

export const migration015: Migration = {
  version: 15,
  name: 'studio-mode',
  up(db) {
    db.exec(`
      -- One row per Studio title. The snapshot is the whole resumable workspace:
      -- form, project, look, narration, music and the last view/point.
      CREATE TABLE studio_projects (
        project_id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        type TEXT NOT NULL,
        format_json TEXT NOT NULL DEFAULT '{}',
        snapshot_json TEXT NOT NULL DEFAULT '{}',
        stage TEXT NOT NULL DEFAULT 'script',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE studio_progress (
        project_id TEXT PRIMARY KEY REFERENCES studio_projects(project_id) ON DELETE CASCADE,
        completed_seasons INTEGER NOT NULL DEFAULT 0,
        completed_episodes INTEGER NOT NULL DEFAULT 0,
        completed_parts INTEGER NOT NULL DEFAULT 0,
        current_season INTEGER NOT NULL DEFAULT 1,
        current_episode INTEGER NOT NULL DEFAULT 1,
        current_part INTEGER NOT NULL DEFAULT 1,
        stage TEXT NOT NULL DEFAULT 'script',
        updated_at INTEGER NOT NULL
      );

      -- History is kept; the newest row per stage is the live approval.
      CREATE TABLE studio_approvals (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES studio_projects(project_id) ON DELETE CASCADE,
        stage TEXT NOT NULL,
        version_hash TEXT NOT NULL,
        user TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        stale INTEGER NOT NULL DEFAULT 0
      );

      CREATE INDEX studio_approvals_stage ON studio_approvals (project_id, stage, created_at DESC);

      CREATE TABLE studio_folders (
        project_id TEXT PRIMARY KEY REFERENCES studio_projects(project_id) ON DELETE CASCADE,
        root TEXT NOT NULL,
        folder_name TEXT NOT NULL,
        folder_path TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE UNIQUE INDEX studio_folder_name ON studio_folders (root, lower(folder_name));

      CREATE TABLE studio_continuity (
        project_id TEXT PRIMARY KEY REFERENCES studio_projects(project_id) ON DELETE CASCADE,
        bible_text TEXT NOT NULL DEFAULT '',
        bible_approved INTEGER NOT NULL DEFAULT 0,
        bible_hash TEXT NOT NULL DEFAULT '',
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE studio_summaries (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES studio_projects(project_id) ON DELETE CASCADE,
        season INTEGER NOT NULL,
        episode INTEGER NOT NULL,
        summary_json TEXT NOT NULL,
        approved INTEGER NOT NULL DEFAULT 0,
        version_hash TEXT NOT NULL DEFAULT '',
        updated_at INTEGER NOT NULL
      );

      CREATE UNIQUE INDEX studio_summary_episode ON studio_summaries (project_id, season, episode);
    `);
  },
};

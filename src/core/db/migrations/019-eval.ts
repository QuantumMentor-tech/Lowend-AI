import type { Migration } from '../migrate';

export const migration019: Migration = {
  version: 19,
  name: 'internal-eval',
  up(db) {
    db.exec(`
      CREATE TABLE eval_runs (
        id TEXT PRIMARY KEY,
        app_version TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        auto_passed INTEGER NOT NULL DEFAULT 0,
        auto_total INTEGER NOT NULL DEFAULT 0,
        manual_passed INTEGER NOT NULL DEFAULT 0,
        manual_failed INTEGER NOT NULL DEFAULT 0,
        results_json TEXT NOT NULL
      );

      CREATE INDEX eval_runs_version ON eval_runs (app_version, created_at DESC);
    `);
  },
};

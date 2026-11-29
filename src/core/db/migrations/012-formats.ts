import type { Migration } from '../migrate';

export const migration012: Migration = {
  version: 12,
  name: 'formats',
  up(db) {
    db.exec(`
      -- Saved plans for the non-story formats. Each plan is the exact JSON the
      -- pipeline consumed, so re-opening a project shows what was built.
      CREATE TABLE format_plans (
        project_id TEXT NOT NULL,
        format TEXT NOT NULL,
        plan TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (project_id, format)
      );
    `);
  },
};

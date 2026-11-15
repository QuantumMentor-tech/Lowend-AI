import type { Migration } from '../migrate';

export const migration003: Migration = {
  version: 3,
  name: 'cost-ledger',
  up(db) {
    db.exec(`
      CREATE TABLE cost_ledger (
        id TEXT PRIMARY KEY,
        project_id TEXT,
        action TEXT NOT NULL,
        kind TEXT NOT NULL,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        estimated REAL NOT NULL DEFAULT 0,
        actual REAL NOT NULL DEFAULT 0,
        currency TEXT NOT NULL DEFAULT 'USD',
        units REAL,
        unit TEXT,
        status TEXT NOT NULL DEFAULT 'ok',
        error_code TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX cost_ledger_project ON cost_ledger(project_id, created_at DESC);
      CREATE INDEX cost_ledger_created ON cost_ledger(created_at DESC);
    `);
  },
};

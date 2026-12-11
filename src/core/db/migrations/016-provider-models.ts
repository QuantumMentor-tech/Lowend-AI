import type { Migration } from '../migrate';

export const migration016: Migration = {
  version: 16,
  name: 'provider-models',
  up(db) {
    db.exec(`
      -- Cached model-list results per provider, with the time they were fetched.
      CREATE TABLE provider_models (
        provider TEXT PRIMARY KEY,
        models_json TEXT NOT NULL DEFAULT '[]',
        blocked_json TEXT NOT NULL DEFAULT '[]',
        source TEXT NOT NULL DEFAULT 'endpoint',
        message TEXT NOT NULL DEFAULT '',
        fetched_at INTEGER NOT NULL
      );
    `);
  },
};

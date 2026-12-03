import type { Migration } from '../migrate';

export const migration013: Migration = {
  version: 13,
  name: 'model-queue',
  up(db) {
    db.exec(`
      -- Persisted model download queue. One worker drains it in position order,
      -- so a killed app resumes from .part files without re-downloading.
      CREATE TABLE model_queue (
        item_id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        position INTEGER NOT NULL,
        folder TEXT,
        error TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX model_queue_position ON model_queue(status, position);
    `);
  },
};

import type { Migration } from '../migrate';

export const migration014: Migration = {
  version: 14,
  name: 'build-history',
  up(db) {
    // Existing rows keep their old shape; the new columns default to zero/empty.
    db.exec(`
      ALTER TABLE renders ADD COLUMN mode TEXT;
      UPDATE renders SET mode = CASE WHEN preview = 1 THEN 'preview' ELSE 'full' END;
      ALTER TABLE renders ADD COLUMN file_size_bytes INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE renders ADD COLUMN actual_usd REAL NOT NULL DEFAULT 0;
      ALTER TABLE renders ADD COLUMN estimate_low_usd REAL NOT NULL DEFAULT 0;
      ALTER TABLE renders ADD COLUMN estimate_high_usd REAL NOT NULL DEFAULT 0;
      ALTER TABLE renders ADD COLUMN failed_scenes TEXT NOT NULL DEFAULT '[]';
    `);
  },
};

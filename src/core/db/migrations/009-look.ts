import type { Migration } from '../migrate';

export const migration009: Migration = {
  version: 9,
  name: 'look',
  up(db) {
    // "My styles": a named style the user saved, with its own look knobs and 1–6
    // reference images. The knobs are JSON so the look can grow without a table.
    db.exec(`
      CREATE TABLE my_styles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        prompt_suffix TEXT NOT NULL DEFAULT '',
        reference_images TEXT,
        grade TEXT,
        effects TEXT,
        captions TEXT,
        watermark TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX idx_my_styles_created ON my_styles (created_at DESC);
    `);
  },
};

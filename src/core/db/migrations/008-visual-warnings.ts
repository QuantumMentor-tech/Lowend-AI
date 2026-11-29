import type { Migration } from '../migrate';

export const migration008: Migration = {
  version: 8,
  name: 'visual-warnings',
  up(db) {
    // Non-fatal notes (e.g. "text only, the model has no reference support")
    // travel with the asset so the UI can explain why consistency was skipped.
    db.exec('ALTER TABLE visual_assets ADD COLUMN warnings TEXT');
  },
};

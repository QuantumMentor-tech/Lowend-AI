import type { Migration } from '../migrate';

export const migration006: Migration = {
  version: 6,
  name: 'character-studio',
  up(db) {
    db.exec(`
      CREATE TABLE entity_profiles (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        type TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        scope TEXT NOT NULL DEFAULT 'project',
        season_id TEXT,
        place_kind TEXT,
        photo_path TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      -- One profile per name *per scope*, so promoting a copy to a season or the
      -- library does not collide with the project-level original.
      CREATE UNIQUE INDEX entity_profiles_name
        ON entity_profiles(project_id, type, lower(name), scope, COALESCE(season_id, ''));

      CREATE TABLE entity_assets (
        id TEXT PRIMARY KEY,
        entity_id TEXT NOT NULL REFERENCES entity_profiles(id) ON DELETE CASCADE,
        project_id TEXT NOT NULL,
        type TEXT NOT NULL,
        scope TEXT NOT NULL DEFAULT 'project',
        kind TEXT NOT NULL,
        variant TEXT NOT NULL,
        path TEXT NOT NULL,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        prompt TEXT NOT NULL,
        width INTEGER,
        height INTEGER,
        created_at INTEGER NOT NULL,
        UNIQUE (entity_id, kind, variant)
      );

      CREATE INDEX entity_assets_entity ON entity_assets(entity_id, kind);
    `);
  },
};

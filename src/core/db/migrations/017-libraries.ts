import type { Migration } from '../migrate';

export const migration017: Migration = {
  version: 17,
  name: 'libraries',
  up(db) {
    db.exec(`
      -- 1) Consistency Library: Character, Voice, Building, Place, Object, Tool
      CREATE TABLE consistency_entities (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        scope TEXT NOT NULL DEFAULT 'project',
        project_id TEXT,
        source_global_id TEXT,
        source_version INTEGER,
        name TEXT NOT NULL,
        tag TEXT NOT NULL,
        aliases_json TEXT NOT NULL DEFAULT '[]',
        prompt TEXT NOT NULL DEFAULT '',
        images_json TEXT NOT NULL DEFAULT '[]',
        sheet_path TEXT,
        voice_id TEXT,
        voice_prompt TEXT NOT NULL DEFAULT '',
        voice_audio_path TEXT,
        version INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX consistency_entities_scope ON consistency_entities (scope, project_id, type);
      CREATE INDEX consistency_entities_tag ON consistency_entities (lower(tag));

      CREATE TABLE consistency_versions (
        id TEXT PRIMARY KEY,
        entity_id TEXT NOT NULL REFERENCES consistency_entities(id) ON DELETE CASCADE,
        version INTEGER NOT NULL,
        snapshot_json TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL
      );

      CREATE INDEX consistency_versions_entity ON consistency_versions (entity_id, version DESC);

      -- 2) Camera Angle Library: presets by style (Cinematic, Cartoon, Anime, Donghua)
      CREATE TABLE camera_presets (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        style TEXT NOT NULL,
        shot_size TEXT NOT NULL,
        lens_angle TEXT NOT NULL,
        movement_path TEXT NOT NULL,
        pacing TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        prompt_snippet TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL DEFAULT 'user',
        approved INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX camera_presets_style ON camera_presets (style, approved);

      -- 3) Novel Library: Project > Season > Chapter/Episode
      CREATE TABLE novel_chapters (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        project_title TEXT NOT NULL DEFAULT '',
        season_number INTEGER NOT NULL DEFAULT 1,
        chapter_number INTEGER NOT NULL DEFAULT 1,
        title TEXT NOT NULL,
        text TEXT NOT NULL DEFAULT '',
        audio_path TEXT,
        audio_voice TEXT,
        audio_duration_sec REAL,
        version INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX novel_chapters_hierarchy ON novel_chapters (project_id, season_number, chapter_number);

      CREATE TABLE novel_versions (
        id TEXT PRIMARY KEY,
        chapter_id TEXT NOT NULL REFERENCES novel_chapters(id) ON DELETE CASCADE,
        version INTEGER NOT NULL,
        title TEXT NOT NULL,
        text TEXT NOT NULL,
        audio_path TEXT,
        audio_voice TEXT,
        note TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL
      );

      CREATE INDEX novel_versions_chapter ON novel_versions (chapter_id, version DESC);
    `);
  },
};

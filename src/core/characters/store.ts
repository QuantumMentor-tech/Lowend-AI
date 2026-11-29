// Profiles + generated assets. One row per asset, so every picture keeps its
// own provider/model and regenerating one never touches another.
import type { Db } from '../db/sqlite';
import type { EntityAsset, EntityProfile, EntityScope, EntityType } from '../../shared/characters';

interface ProfileRow {
  id: string;
  project_id: string;
  type: string;
  name: string;
  description: string;
  scope: string;
  season_id: string | null;
  place_kind: string | null;
  photo_path: string | null;
  created_at: number;
  updated_at: number;
}

interface AssetRow {
  id: string;
  entity_id: string;
  project_id: string;
  type: string;
  scope: string;
  kind: string;
  variant: string;
  path: string;
  provider: string;
  model: string;
  prompt: string;
  width: number | null;
  height: number | null;
  created_at: number;
}

function toProfile(row: ProfileRow): EntityProfile {
  return {
    id: row.id,
    projectId: row.project_id,
    type: row.type as EntityType,
    name: row.name,
    description: row.description,
    scope: (row.scope === 'season' || row.scope === 'library' ? row.scope : 'project') as EntityScope,
    seasonId: row.season_id,
    placeKind:
      row.place_kind === 'indoor' || row.place_kind === 'outdoor' || row.place_kind === 'mixed' ? row.place_kind : null,
    photoPath: row.photo_path,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toAsset(row: AssetRow): EntityAsset {
  return {
    id: row.id,
    entityId: row.entity_id,
    projectId: row.project_id,
    type: row.type as EntityType,
    scope: (row.scope === 'season' || row.scope === 'library' ? row.scope : 'project') as EntityScope,
    kind: row.kind,
    variant: row.variant,
    path: row.path,
    provider: row.provider,
    model: row.model,
    prompt: row.prompt,
    width: row.width,
    height: row.height,
    createdAt: row.created_at,
  };
}

export class EntityStore {
  constructor(private readonly db: Db) {}

  /** Create or refresh a profile by (project, type, name); assets are untouched. */
  upsertProfile(input: {
    projectId: string;
    type: EntityType;
    name: string;
    description: string;
    placeKind?: EntityProfile['placeKind'];
    now: number;
  }): EntityProfile {
    const existing = this.findByName(input.projectId, input.type, input.name);
    if (existing) {
      if (existing.description !== input.description) {
        this.db
          .prepare('UPDATE entity_profiles SET description = ?, updated_at = ? WHERE id = ?')
          .run(input.description, input.now, existing.id);
      }
      return this.getProfile(existing.id) as EntityProfile;
    }
    const id = globalThis.crypto.randomUUID();
    this.db
      .prepare(
        'INSERT INTO entity_profiles (id, project_id, type, name, description, scope, season_id, place_kind, photo_path, created_at, updated_at)' +
          " VALUES (?, ?, ?, ?, ?, 'project', NULL, ?, NULL, ?, ?)",
      )
      .run(
        id,
        input.projectId,
        input.type,
        input.name,
        input.description,
        input.placeKind ?? null,
        input.now,
        input.now,
      );
    return this.getProfile(id) as EntityProfile;
  }

  getProfile(id: string): EntityProfile | null {
    const row = this.db.prepare('SELECT * FROM entity_profiles WHERE id = ?').get(id) as unknown as
      ProfileRow | undefined;
    return row ? toProfile(row) : null;
  }

  findByName(projectId: string, type: EntityType, name: string): EntityProfile | null {
    const row = this.db
      .prepare('SELECT * FROM entity_profiles WHERE project_id = ? AND type = ? AND lower(name) = lower(?)')
      .get(projectId, type, name) as unknown as ProfileRow | undefined;
    return row ? toProfile(row) : null;
  }

  listProfiles(projectId: string, type: EntityType): EntityProfile[] {
    const rows = this.db
      .prepare('SELECT * FROM entity_profiles WHERE project_id = ? AND type = ? ORDER BY name ASC')
      .all(projectId, type) as unknown as ProfileRow[];
    return rows.map(toProfile);
  }

  setPhoto(id: string, photoPath: string | null, now: number): void {
    this.db.prepare('UPDATE entity_profiles SET photo_path = ?, updated_at = ? WHERE id = ?').run(photoPath, now, id);
  }

  setScope(id: string, scope: EntityScope, seasonId: string | null, now: number): void {
    this.db
      .prepare('UPDATE entity_profiles SET scope = ?, season_id = ?, updated_at = ? WHERE id = ?')
      .run(scope, seasonId, now, id);
  }

  listAssets(entityId: string): EntityAsset[] {
    const rows = this.db
      .prepare('SELECT * FROM entity_assets WHERE entity_id = ? ORDER BY created_at ASC, variant ASC')
      .all(entityId) as unknown as AssetRow[];
    return rows.map(toAsset);
  }

  getAsset(id: string): EntityAsset | null {
    const row = this.db.prepare('SELECT * FROM entity_assets WHERE id = ?').get(id) as unknown as AssetRow | undefined;
    return row ? toAsset(row) : null;
  }

  /** Replace the asset for (entity, kind, variant); other variants keep their provider/model. */
  putAsset(asset: EntityAsset): void {
    this.db
      .prepare(
        'INSERT INTO entity_assets (id, entity_id, project_id, type, scope, kind, variant, path, provider, model, prompt, width, height, created_at)' +
          ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)' +
          ' ON CONFLICT(entity_id, kind, variant) DO UPDATE SET' +
          '  path = excluded.path, provider = excluded.provider, model = excluded.model, prompt = excluded.prompt,' +
          '  width = excluded.width, height = excluded.height, created_at = excluded.created_at, scope = excluded.scope',
      )
      .run(
        asset.id,
        asset.entityId,
        asset.projectId,
        asset.type,
        asset.scope,
        asset.kind,
        asset.variant,
        asset.path,
        asset.provider,
        asset.model,
        asset.prompt,
        asset.width,
        asset.height,
        asset.createdAt,
      );
  }

  /** Keep exactly one portrait for the entity and mark it as the chosen one. */
  pickPortrait(entityId: string, assetId: string): void {
    const chosen = this.getAsset(assetId);
    if (!chosen || chosen.entityId !== entityId) return;
    this.db
      .prepare("DELETE FROM entity_assets WHERE entity_id = ? AND kind = 'portrait' AND id <> ?")
      .run(entityId, assetId);
    this.db.prepare("UPDATE entity_assets SET variant = 'chosen' WHERE id = ?").run(assetId);
  }

  removeAsset(id: string): void {
    this.db.prepare('DELETE FROM entity_assets WHERE id = ?').run(id);
  }

  removeAssets(entityId: string, kind: string): void {
    this.db.prepare('DELETE FROM entity_assets WHERE entity_id = ? AND kind = ?').run(entityId, kind);
  }

  deleteProfile(id: string): void {
    this.db.prepare('DELETE FROM entity_assets WHERE entity_id = ?').run(id);
    this.db.prepare('DELETE FROM entity_profiles WHERE id = ?').run(id);
  }

  /** Copy a profile and all of its assets into another scope (season/library). */
  promote(id: string, scope: EntityScope, seasonId: string | null, now: number): EntityProfile | null {
    const source = this.getProfile(id);
    if (!source) return null;
    const copyId = globalThis.crypto.randomUUID();
    this.db
      .prepare(
        'INSERT INTO entity_profiles (id, project_id, type, name, description, scope, season_id, place_kind, photo_path, created_at, updated_at)' +
          ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        copyId,
        source.projectId,
        source.type,
        source.name,
        source.description,
        scope,
        seasonId,
        source.placeKind,
        source.photoPath,
        now,
        now,
      );
    for (const asset of this.listAssets(id)) {
      this.db
        .prepare(
          'INSERT INTO entity_assets (id, entity_id, project_id, type, scope, kind, variant, path, provider, model, prompt, width, height, created_at)' +
            ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .run(
          globalThis.crypto.randomUUID(),
          copyId,
          asset.projectId,
          asset.type,
          scope,
          asset.kind,
          asset.variant,
          asset.path,
          asset.provider,
          asset.model,
          asset.prompt,
          asset.width,
          asset.height,
          now,
        );
    }
    return this.getProfile(copyId);
  }
}

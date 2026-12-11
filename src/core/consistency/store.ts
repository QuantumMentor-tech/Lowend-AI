import { randomUUID } from 'node:crypto';
import type { Db } from '../db/sqlite';
import type {
  ConsistencyEntity,
  ConsistencyEntityType,
  ConsistencyExportBundle,
  ConsistencySaveInput,
  ConsistencyScope,
  ConsistencyVersion,
  TagCollision,
} from '../../shared/libraries';
import { normalizeAliases, normalizeTagHandle } from './linter';

interface EntityRow {
  id: string;
  type: string;
  scope: string;
  project_id: string | null;
  source_global_id: string | null;
  source_version: number | null;
  name: string;
  tag: string;
  aliases_json: string;
  prompt: string;
  images_json: string;
  sheet_path: string | null;
  voice_id: string | null;
  voice_prompt: string;
  voice_audio_path: string | null;
  version: number;
  created_at: number;
  updated_at: number;
}

interface VersionRow {
  id: string;
  entity_id: string;
  version: number;
  snapshot_json: string;
  note: string;
  created_at: number;
}

export class TagCollisionError extends Error {
  readonly collisions: TagCollision[];
  constructor(collisions: TagCollision[]) {
    const first = collisions[0];
    super(
      first
        ? `Tag "${first.handle}" is already used by "${first.conflictingName}" (${first.conflictingScope})`
        : 'Tag collision detected',
    );
    this.name = 'TagCollisionError';
    this.collisions = collisions;
  }
}

function parseJsonArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function rowToEntity(row: EntityRow): ConsistencyEntity {
  return {
    id: row.id,
    type: row.type as ConsistencyEntityType,
    scope: row.scope as ConsistencyScope,
    projectId: row.project_id,
    sourceGlobalId: row.source_global_id,
    sourceVersion: row.source_version,
    name: row.name,
    tag: row.tag,
    aliases: parseJsonArray(row.aliases_json),
    prompt: row.prompt,
    images: parseJsonArray(row.images_json),
    sheetPath: row.sheet_path,
    voiceId: row.voice_id,
    voicePrompt: row.voice_prompt,
    voiceAudioPath: row.voice_audio_path,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface ConsistencyListFilter {
  scope?: ConsistencyScope | 'all';
  projectId?: string | null;
  type?: ConsistencyEntityType | 'all';
  query?: string;
}

export class ConsistencyStore {
  constructor(private readonly db: Db) {}

  list(filter: ConsistencyListFilter = {}): ConsistencyEntity[] {
    const rows = this.db
      .prepare('SELECT * FROM consistency_entities ORDER BY updated_at DESC, name ASC')
      .all() as unknown as EntityRow[];

    let items = rows.map(rowToEntity);

    if (filter.scope && filter.scope !== 'all') {
      items = items.filter((item) => item.scope === filter.scope);
    }
    if (filter.projectId) {
      items = items.filter(
        (item) => item.scope === 'global' || item.projectId === filter.projectId,
      );
    }
    if (filter.type && filter.type !== 'all') {
      items = items.filter((item) => item.type === filter.type);
    }
    if (filter.query && filter.query.trim()) {
      const q = filter.query.trim().toLowerCase();
      items = items.filter(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          item.tag.toLowerCase().includes(q) ||
          item.aliases.some((a) => a.toLowerCase().includes(q)) ||
          item.prompt.toLowerCase().includes(q),
      );
    }

    return items;
  }

  get(id: string): ConsistencyEntity | null {
    const row = this.db
      .prepare('SELECT * FROM consistency_entities WHERE id = ?')
      .get(id) as unknown as EntityRow | undefined;
    return row ? rowToEntity(row) : null;
  }

  /**
   * Check whether `tag` or any `aliases` collide with existing entities in the
   * same scope (for `project`, checks that project; for `global`, checks global).
   */
  checkCollisions(
    tag: string,
    aliases: readonly string[],
    scope: ConsistencyScope,
    projectId: string | null,
    excludeId?: string,
  ): TagCollision[] {
    const candidateHandles = [
      normalizeTagHandle(tag).toLowerCase(),
      ...aliases.map((a) => normalizeTagHandle(a).toLowerCase()),
    ];
    const rows = this.db
      .prepare('SELECT * FROM consistency_entities WHERE scope = ?')
      .all(scope) as unknown as EntityRow[];

    const collisions: TagCollision[] = [];
    for (const row of rows) {
      if (excludeId && row.id === excludeId) continue;
      if (scope === 'project' && projectId && row.project_id !== projectId) continue;

      const existing = rowToEntity(row);
      const existingHandles = new Set([
        existing.tag.toLowerCase(),
        ...existing.aliases.map((a) => a.toLowerCase()),
      ]);
      for (const handle of candidateHandles) {
        if (existingHandles.has(handle)) {
          collisions.push({
            handle,
            conflictingEntityId: existing.id,
            conflictingName: existing.name,
            conflictingScope: existing.scope,
          });
        }
      }
    }
    return collisions;
  }

  private recordVersion(entity: ConsistencyEntity, note: string, now: number): void {
    this.db
      .prepare(
        `INSERT INTO consistency_versions (id, entity_id, version, snapshot_json, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(randomUUID(), entity.id, entity.version, JSON.stringify(entity), note, now);
  }

  save(input: ConsistencySaveInput): ConsistencyEntity {
    const now = Date.now();
    const scope: ConsistencyScope = input.scope;
    const projectId = scope === 'project' ? (input.projectId ?? 'default') : null;
    const canonicalTag = normalizeTagHandle(input.tag || input.name);
    const existing = input.id ? this.get(input.id) : null;

    // Rename-safe: if the canonical tag changed, preserve the old tag as an alias.
    const rawAliases = [...(input.aliases ?? existing?.aliases ?? [])];
    if (existing && existing.tag.toLowerCase() !== canonicalTag.toLowerCase()) {
      rawAliases.unshift(existing.tag);
    }
    const aliases = normalizeAliases(rawAliases, canonicalTag);

    const collisions = this.checkCollisions(canonicalTag, aliases, scope, projectId, existing?.id);
    if (collisions.length > 0) {
      throw new TagCollisionError(collisions);
    }

    const images = input.images ?? existing?.images ?? [];
    const sheetPath =
      input.type === 'character'
        ? (input.sheetPath !== undefined ? input.sheetPath : existing?.sheetPath ?? null)
        : null;
    const voiceId =
      input.type === 'character'
        ? (input.voiceId !== undefined ? input.voiceId : existing?.voiceId ?? null)
        : null;
    const voicePrompt =
      input.type === 'character'
        ? (input.voicePrompt ?? existing?.voicePrompt ?? '')
        : '';
    const voiceAudioPath =
      input.type === 'character'
        ? (input.voiceAudioPath !== undefined
            ? input.voiceAudioPath
            : existing?.voiceAudioPath ?? null)
        : null;

    if (!existing) {
      const id = input.id ?? randomUUID();
      const entity: ConsistencyEntity = {
        id,
        type: input.type,
        scope,
        projectId,
        sourceGlobalId: null,
        sourceVersion: null,
        name: input.name.trim(),
        tag: canonicalTag,
        aliases,
        prompt: input.prompt,
        images,
        sheetPath,
        voiceId,
        voicePrompt,
        voiceAudioPath,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      this.db
        .prepare(
          `INSERT INTO consistency_entities (
            id, type, scope, project_id, source_global_id, source_version,
            name, tag, aliases_json, prompt, images_json, sheet_path,
            voice_id, voice_prompt, voice_audio_path, version, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          entity.id,
          entity.type,
          entity.scope,
          entity.projectId,
          entity.sourceGlobalId,
          entity.sourceVersion,
          entity.name,
          entity.tag,
          JSON.stringify(entity.aliases),
          entity.prompt,
          JSON.stringify(entity.images),
          entity.sheetPath,
          entity.voiceId,
          entity.voicePrompt,
          entity.voiceAudioPath,
          entity.version,
          entity.createdAt,
          entity.updatedAt,
        );
      this.recordVersion(entity, input.note ?? 'Created', now);
      return entity;
    }

    const nextVersion = existing.version + 1;
    const updated: ConsistencyEntity = {
      ...existing,
      type: input.type,
      scope,
      projectId,
      name: input.name.trim(),
      tag: canonicalTag,
      aliases,
      prompt: input.prompt,
      images,
      sheetPath,
      voiceId,
      voicePrompt,
      voiceAudioPath,
      version: nextVersion,
      updatedAt: now,
    };

    this.db
      .prepare(
        `UPDATE consistency_entities SET
          type = ?, scope = ?, project_id = ?, name = ?, tag = ?, aliases_json = ?,
          prompt = ?, images_json = ?, sheet_path = ?, voice_id = ?, voice_prompt = ?,
          voice_audio_path = ?, version = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        updated.type,
        updated.scope,
        updated.projectId,
        updated.name,
        updated.tag,
        JSON.stringify(updated.aliases),
        updated.prompt,
        JSON.stringify(updated.images),
        updated.sheetPath,
        updated.voiceId,
        updated.voicePrompt,
        updated.voiceAudioPath,
        updated.version,
        updated.updatedAt,
        updated.id,
      );
    this.recordVersion(updated, input.note ?? 'Updated', now);
    return updated;
  }

  /**
   * Copy-on-use with a link back: copies a Global entity into a Project scope
   * (recording `sourceGlobalId` and `sourceVersion`), or promotes a Project
   * entity into Global scope.
   */
  copyToScope(
    id: string,
    targetScope: ConsistencyScope,
    targetProjectId?: string | null,
  ): ConsistencyEntity {
    const source = this.get(id);
    if (!source) throw new Error(`Consistency entity not found: ${id}`);

    const now = Date.now();
    const projectId = targetScope === 'project' ? (targetProjectId ?? 'default') : null;

    // Resolve unique tag if collision exists in target scope
    let candidateTag = source.tag;
    let suffix = 2;
    while (this.checkCollisions(candidateTag, [], targetScope, projectId).length > 0) {
      candidateTag = `${source.tag}_${suffix++}`;
    }

    const copy: ConsistencyEntity = {
      ...source,
      id: randomUUID(),
      scope: targetScope,
      projectId,
      sourceGlobalId: targetScope === 'project' && source.scope === 'global' ? source.id : source.sourceGlobalId,
      sourceVersion: targetScope === 'project' && source.scope === 'global' ? source.version : source.sourceVersion,
      tag: candidateTag,
      aliases: normalizeAliases(source.aliases, candidateTag),
      version: 1,
      createdAt: now,
      updatedAt: now,
    };

    this.db
      .prepare(
        `INSERT INTO consistency_entities (
          id, type, scope, project_id, source_global_id, source_version,
          name, tag, aliases_json, prompt, images_json, sheet_path,
          voice_id, voice_prompt, voice_audio_path, version, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        copy.id,
        copy.type,
        copy.scope,
        copy.projectId,
        copy.sourceGlobalId,
        copy.sourceVersion,
        copy.name,
        copy.tag,
        JSON.stringify(copy.aliases),
        copy.prompt,
        JSON.stringify(copy.images),
        copy.sheetPath,
        copy.voiceId,
        copy.voicePrompt,
        copy.voiceAudioPath,
        copy.version,
        copy.createdAt,
        copy.updatedAt,
      );
    this.recordVersion(
      copy,
      targetScope === 'project' ? `Copied from global ${source.tag}` : `Promoted to global`,
      now,
    );
    return copy;
  }

  delete(id: string): boolean {
    const info = this.db.prepare('DELETE FROM consistency_entities WHERE id = ?').run(id);
    return Number(info.changes) > 0;
  }

  versions(entityId: string): ConsistencyVersion[] {
    const rows = this.db
      .prepare('SELECT * FROM consistency_versions WHERE entity_id = ? ORDER BY version DESC')
      .all(entityId) as unknown as VersionRow[];
    return rows.map((row) => ({
      id: row.id,
      entityId: row.entity_id,
      version: row.version,
      snapshot: JSON.parse(row.snapshot_json) as ConsistencyEntity,
      note: row.note,
      createdAt: row.created_at,
    }));
  }

  restoreVersion(entityId: string, version: number): ConsistencyEntity {
    const rows = this.versions(entityId);
    const target = rows.find((v) => v.version === version);
    if (!target) throw new Error(`Version ${version} not found for entity ${entityId}`);
    const snap = target.snapshot;
    return this.save({
      id: entityId,
      type: snap.type,
      scope: snap.scope,
      projectId: snap.projectId,
      name: snap.name,
      tag: snap.tag,
      aliases: snap.aliases,
      prompt: snap.prompt,
      images: snap.images,
      sheetPath: snap.sheetPath,
      voiceId: snap.voiceId,
      voicePrompt: snap.voicePrompt,
      voiceAudioPath: snap.voiceAudioPath,
      note: `Restored from v${version}`,
    });
  }

  exportBundle(filter: ConsistencyListFilter = {}): ConsistencyExportBundle {
    return {
      format: 'lowend-consistency-v1',
      exportedAt: Date.now(),
      entities: this.list(filter),
    };
  }

  importBundle(
    bundle: ConsistencyExportBundle,
    targetScope?: ConsistencyScope,
    targetProjectId?: string | null,
  ): { imported: ConsistencyEntity[]; skipped: number } {
    const imported: ConsistencyEntity[] = [];
    let skipped = 0;
    for (const raw of bundle.entities ?? []) {
      const scope = targetScope ?? raw.scope ?? 'project';
      const projectId = scope === 'project' ? (targetProjectId ?? raw.projectId ?? 'default') : null;
      let tag = normalizeTagHandle(raw.tag || raw.name);
      let suffix = 2;
      while (this.checkCollisions(tag, [], scope, projectId).length > 0) {
        tag = `${normalizeTagHandle(raw.tag || raw.name)}_${suffix++}`;
      }
      try {
        const saved = this.save({
          type: raw.type,
          scope,
          projectId,
          name: raw.name,
          tag,
          aliases: raw.aliases,
          prompt: raw.prompt,
          images: raw.images,
          sheetPath: raw.sheetPath,
          voiceId: raw.voiceId,
          voicePrompt: raw.voicePrompt,
          voiceAudioPath: raw.voiceAudioPath,
          note: 'Imported',
        });
        imported.push(saved);
      } catch {
        skipped++;
      }
    }
    return { imported, skipped };
  }
}

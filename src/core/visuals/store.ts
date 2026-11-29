// Durable record of which picture covers which scenes, plus the prompt-hash
// cache that makes re-runs free.
import type { Db } from '../db/sqlite';
import type { CameraMove, PictureVariant, VisualAssetInfo } from '../../shared/visuals';

interface AssetRow {
  project_id: string;
  group_index: number;
  scene_idx: number;
  path: string;
  source: string;
  provider: string;
  model: string;
  license: string;
  source_url: string | null;
  prompt: string;
  prompt_hash: string;
  width: number | null;
  height: number | null;
  camera: string;
  variant: string;
  created_at: number;
  warnings: string | null;
}

interface CacheRow {
  prompt_hash: string;
  path: string;
  source: string;
  provider: string;
  model: string;
  license: string;
  source_url: string | null;
  width: number | null;
  height: number | null;
}

export interface CacheEntry {
  path: string;
  source: 'stock' | 'ai' | 'upload';
  provider: string;
  model: string;
  license: string;
  sourceUrl: string | null;
  width: number | null;
  height: number | null;
}

function parseWarnings(raw: string | null): string[] | undefined {
  if (!raw) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return undefined;
    const list = parsed.filter((item): item is string => typeof item === 'string');
    return list.length ? list : undefined;
  } catch {
    return undefined;
  }
}

function toAsset(row: AssetRow): VisualAssetInfo {
  return {
    projectId: row.project_id,
    groupIndex: row.group_index,
    sceneIdx: row.scene_idx,
    path: row.path,
    source: (row.source === 'ai' ? 'ai' : row.source === 'upload' ? 'upload' : 'stock') as VisualAssetInfo['source'],
    provider: row.provider,
    model: row.model,
    license: row.license,
    sourceUrl: row.source_url,
    prompt: row.prompt,
    promptHash: row.prompt_hash,
    width: row.width,
    height: row.height,
    camera: row.camera as CameraMove,
    variant: row.variant as PictureVariant,
    createdAt: row.created_at,
    warnings: parseWarnings(row.warnings),
  };
}

export class VisualStore {
  constructor(private readonly db: Db) {}

  upsert(asset: VisualAssetInfo): void {
    this.db
      .prepare(
        'INSERT INTO visual_assets (project_id, group_index, scene_idx, path, source, provider, model, license,' +
          ' source_url, prompt, prompt_hash, width, height, camera, variant, created_at, warnings)' +
          ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)' +
          ' ON CONFLICT(project_id, group_index) DO UPDATE SET scene_idx = excluded.scene_idx, path = excluded.path,' +
          '  source = excluded.source, provider = excluded.provider, model = excluded.model, license = excluded.license,' +
          '  source_url = excluded.source_url, prompt = excluded.prompt, prompt_hash = excluded.prompt_hash,' +
          '  width = excluded.width, height = excluded.height, camera = excluded.camera, variant = excluded.variant,' +
          '  created_at = excluded.created_at, warnings = excluded.warnings',
      )
      .run(
        asset.projectId,
        asset.groupIndex,
        asset.sceneIdx,
        asset.path,
        asset.source,
        asset.provider,
        asset.model,
        asset.license,
        asset.sourceUrl,
        asset.prompt,
        asset.promptHash,
        asset.width,
        asset.height,
        asset.camera,
        asset.variant,
        asset.createdAt,
        asset.warnings?.length ? JSON.stringify(asset.warnings) : null,
      );
  }

  get(projectId: string, groupIndex: number): VisualAssetInfo | null {
    const row = this.db
      .prepare('SELECT * FROM visual_assets WHERE project_id = ? AND group_index = ?')
      .get(projectId, groupIndex) as unknown as AssetRow | undefined;
    return row ? toAsset(row) : null;
  }

  list(projectId: string): VisualAssetInfo[] {
    const rows = this.db
      .prepare('SELECT * FROM visual_assets WHERE project_id = ? ORDER BY group_index ASC')
      .all(projectId) as unknown as AssetRow[];
    return rows.map(toAsset);
  }

  /** Drop the asset for one group (regenerate / swap / upload). */
  removeGroup(projectId: string, groupIndex: number): void {
    this.db.prepare('DELETE FROM visual_assets WHERE project_id = ? AND group_index = ?').run(projectId, groupIndex);
  }

  clear(projectId: string): void {
    this.db.prepare('DELETE FROM visual_assets WHERE project_id = ?').run(projectId);
  }

  cacheGet(hash: string): CacheEntry | null {
    const row = this.db.prepare('SELECT * FROM visual_cache WHERE prompt_hash = ?').get(hash) as unknown as
      CacheRow | undefined;
    if (!row) return null;
    return {
      path: row.path,
      source: (row.source === 'ai' ? 'ai' : row.source === 'upload' ? 'upload' : 'stock') as CacheEntry['source'],
      provider: row.provider,
      model: row.model,
      license: row.license,
      sourceUrl: row.source_url,
      width: row.width,
      height: row.height,
    };
  }

  cachePut(hash: string, entry: CacheEntry, now = Date.now()): void {
    this.db
      .prepare(
        'INSERT INTO visual_cache (prompt_hash, path, source, provider, model, license, source_url, width, height, created_at)' +
          ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)' +
          ' ON CONFLICT(prompt_hash) DO UPDATE SET path = excluded.path, source = excluded.source,' +
          '  provider = excluded.provider, model = excluded.model, license = excluded.license,' +
          '  source_url = excluded.source_url, width = excluded.width, height = excluded.height, created_at = excluded.created_at',
      )
      .run(
        hash,
        entry.path,
        entry.source,
        entry.provider,
        entry.model,
        entry.license,
        entry.sourceUrl,
        entry.width,
        entry.height,
        now,
      );
  }

  cacheDelete(hash: string): void {
    this.db.prepare('DELETE FROM visual_cache WHERE prompt_hash = ?').run(hash);
  }
}

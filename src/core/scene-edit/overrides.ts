// Per-scene overrides. Reading them is cheap and the worker calls it while it
// builds, so an override takes effect without threading new params through
// every job definition.
import type { Db } from '../db/sqlite';
import type { SceneImageOverride, SceneOverride, SceneOverrideMap, SceneVoiceOverride } from '../../shared/scene-edit';
import { MAX_SCENE_OVERRIDE_SEC, MIN_SCENE_OVERRIDE_SEC } from '../../shared/scene-edit';

interface OverrideRow {
  project_id: string;
  scene_idx: number;
  image_provider: string | null;
  image_model: string | null;
  voice_provider: string | null;
  voice_id: string | null;
  voice_speed: number | null;
  duration_sec: number | null;
  updated_at: number;
}

function clampDuration(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(Math.min(MAX_SCENE_OVERRIDE_SEC, Math.max(MIN_SCENE_OVERRIDE_SEC, n)) * 1000) / 1000;
}

function toOverride(row: OverrideRow): SceneOverride {
  const image: SceneImageOverride | null =
    row.image_provider || row.image_model
      ? { provider: row.image_provider ?? undefined, model: row.image_model ?? undefined }
      : null;
  const voice: SceneVoiceOverride | null =
    row.voice_provider && row.voice_id
      ? {
          provider: row.voice_provider,
          voice: row.voice_id,
          ...(typeof row.voice_speed === 'number' ? { speed: row.voice_speed } : {}),
        }
      : null;
  return { image, voice, durationSec: row.duration_sec };
}

function isEmpty(override: SceneOverride): boolean {
  return !override.image && !override.voice && (override.durationSec === null || override.durationSec === undefined);
}

export class SceneOverrideStore {
  constructor(private readonly db: Db) {}

  list(projectId: string): SceneOverrideMap {
    const rows = this.db
      .prepare('SELECT * FROM scene_overrides WHERE project_id = ? ORDER BY scene_idx ASC')
      .all(projectId) as unknown as OverrideRow[];
    const map: SceneOverrideMap = {};
    for (const row of rows) map[String(row.scene_idx)] = toOverride(row);
    return map;
  }

  get(projectId: string, sceneIdx: number): SceneOverride | null {
    const row = this.db
      .prepare('SELECT * FROM scene_overrides WHERE project_id = ? AND scene_idx = ?')
      .get(projectId, sceneIdx) as unknown as OverrideRow | undefined;
    return row ? toOverride(row) : null;
  }

  /** Write (or clear, when every field is empty) the override for one scene. */
  put(projectId: string, sceneIdx: number, override: SceneOverride, now: number): SceneOverride | null {
    if (isEmpty(override)) {
      this.remove(projectId, sceneIdx);
      return null;
    }
    const speed = override.voice?.speed;
    this.db
      .prepare(
        'INSERT INTO scene_overrides (project_id, scene_idx, image_provider, image_model, voice_provider, voice_id,' +
          ' voice_speed, duration_sec, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)' +
          ' ON CONFLICT(project_id, scene_idx) DO UPDATE SET image_provider = excluded.image_provider,' +
          '  image_model = excluded.image_model, voice_provider = excluded.voice_provider, voice_id = excluded.voice_id,' +
          '  voice_speed = excluded.voice_speed, duration_sec = excluded.duration_sec, updated_at = excluded.updated_at',
      )
      .run(
        projectId,
        sceneIdx,
        override.image?.provider ?? null,
        override.image?.model ?? null,
        override.voice?.provider ?? null,
        override.voice?.voice ?? null,
        typeof speed === 'number' && Number.isFinite(speed) ? speed : null,
        clampDuration(override.durationSec),
        now,
      );
    return this.get(projectId, sceneIdx);
  }

  remove(projectId: string, sceneIdx: number): void {
    this.db.prepare('DELETE FROM scene_overrides WHERE project_id = ? AND scene_idx = ?').run(projectId, sceneIdx);
  }

  clear(projectId: string): void {
    this.db.prepare('DELETE FROM scene_overrides WHERE project_id = ?').run(projectId);
  }

  /**
   * The hand-set length for a scene, if any. This is what the render uses
   * instead of the measured narration length.
   */
  durationFor(projectId: string, sceneIdx: number): number | null {
    const override = this.get(projectId, sceneIdx);
    return override?.durationSec ?? null;
  }

  /** Image provider/model preference for a scene, for the picture fill. */
  imageFor(projectId: string, sceneIdx: number): SceneImageOverride | null {
    return this.get(projectId, sceneIdx)?.image ?? null;
  }

  /** Voice preference for a scene, for the narration render. */
  voiceFor(projectId: string, sceneIdx: number): SceneVoiceOverride | null {
    return this.get(projectId, sceneIdx)?.voice ?? null;
  }
}

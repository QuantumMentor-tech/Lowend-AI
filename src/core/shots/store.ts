// Durable shot per scene. One row per scene, so a hand-set shot survives a
// restart and a re-run of the Auto Director cannot silently replace it.
import type { Db } from '../db/sqlite';
import type {
  SceneShot,
  ShotAngle,
  ShotLens,
  ShotLight,
  ShotMotion,
  ShotSize,
  ShotSource,
  ShotValues,
} from '../../shared/shots';
import { SHOT_ANGLES, SHOT_LENSES, SHOT_LIGHTS, SHOT_MOTIONS, SHOT_SIZES } from '../../shared/shots';

interface ShotRow {
  project_id: string;
  scene_idx: number;
  size: string;
  angle: string;
  lens: string;
  light: string;
  motion: string;
  source: string;
  reason: string;
  updated_at: number;
}

/** Sources that act as a lock: the director must leave them alone. */
export const LOCKED_SOURCES: readonly ShotSource[] = ['manual', 'preset'];

export function isLockedSource(source: ShotSource): boolean {
  return LOCKED_SOURCES.includes(source);
}

function oneOf<T extends string>(value: string, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function toShot(row: ShotRow): SceneShot {
  return {
    sceneIdx: row.scene_idx,
    size: oneOf<ShotSize>(row.size, SHOT_SIZES, 'medium'),
    angle: oneOf<ShotAngle>(row.angle, SHOT_ANGLES, 'eye-level'),
    lens: oneOf<ShotLens>(row.lens, SHOT_LENSES, '35mm'),
    light: oneOf<ShotLight>(row.light, SHOT_LIGHTS, 'natural'),
    motion: oneOf<ShotMotion>(row.motion, SHOT_MOTIONS, 'static'),
    source: row.source === 'manual' || row.source === 'preset' || row.source === 'model' ? row.source : 'auto',
    reason: row.reason,
    updatedAt: row.updated_at,
  };
}

export class SceneShotStore {
  constructor(private readonly db: Db) {}

  list(projectId: string): SceneShot[] {
    const rows = this.db
      .prepare('SELECT * FROM scene_shots WHERE project_id = ? ORDER BY scene_idx ASC')
      .all(projectId) as unknown as ShotRow[];
    return rows.map(toShot);
  }

  get(projectId: string, sceneIdx: number): SceneShot | null {
    const row = this.db
      .prepare('SELECT * FROM scene_shots WHERE project_id = ? AND scene_idx = ?')
      .get(projectId, sceneIdx) as unknown as ShotRow | undefined;
    return row ? toShot(row) : null;
  }

  /** Insert or replace one scene's shot. The caller decides whether it may. */
  put(
    projectId: string,
    sceneIdx: number,
    values: ShotValues,
    source: ShotSource,
    reason: string,
    now: number,
  ): SceneShot {
    this.db
      .prepare(
        'INSERT INTO scene_shots (project_id, scene_idx, size, angle, lens, light, motion, source, reason, updated_at)' +
          ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)' +
          ' ON CONFLICT(project_id, scene_idx) DO UPDATE SET size = excluded.size, angle = excluded.angle,' +
          '  lens = excluded.lens, light = excluded.light, motion = excluded.motion, source = excluded.source,' +
          '  reason = excluded.reason, updated_at = excluded.updated_at',
      )
      .run(
        projectId,
        sceneIdx,
        values.size,
        values.angle,
        values.lens,
        values.light,
        values.motion,
        source,
        reason,
        now,
      );
    return this.get(projectId, sceneIdx) as SceneShot;
  }

  /** Remove the shot for one scene (back to undirected) or for the whole project. */
  remove(projectId: string, sceneIdx?: number): void {
    if (typeof sceneIdx === 'number') {
      this.db.prepare('DELETE FROM scene_shots WHERE project_id = ? AND scene_idx = ?').run(projectId, sceneIdx);
      return;
    }
    this.db.prepare('DELETE FROM scene_shots WHERE project_id = ?').run(projectId);
  }

  /** Fast lookup for the renderer's prompt step and for the director merge. */
  map(projectId: string): Map<number, SceneShot> {
    return new Map(this.list(projectId).map((shot) => [shot.sceneIdx, shot]));
  }
}

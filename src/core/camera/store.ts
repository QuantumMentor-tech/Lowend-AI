import { randomUUID } from 'node:crypto';
import type { Db } from '../db/sqlite';
import type {
  CameraMovementPath,
  CameraPacing,
  CameraPreset,
  CameraPresetInput,
  CameraShotSize,
  CameraStyle,
} from '../../shared/libraries';
import { BUILTIN_CAMERA_PRESETS } from './presets';

interface CameraPresetRow {
  id: string;
  name: string;
  style: string;
  shot_size: string;
  lens_angle: string;
  movement_path: string;
  pacing: string;
  description: string;
  prompt_snippet: string;
  source: string;
  approved: number;
  created_at: number;
  updated_at: number;
}

function rowToPreset(row: CameraPresetRow): CameraPreset {
  return {
    id: row.id,
    name: row.name,
    style: row.style as CameraStyle,
    shotSize: row.shot_size as CameraShotSize,
    lensAngle: row.lens_angle,
    movementPath: row.movement_path as CameraMovementPath,
    pacing: row.pacing as CameraPacing,
    description: row.description,
    promptSnippet: row.prompt_snippet,
    source: (row.source as CameraPreset['source']) ?? 'user',
    approved: row.approved === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface CameraListFilter {
  style?: CameraStyle | 'all';
  query?: string;
  includeUnapproved?: boolean;
}

export class CameraPresetStore {
  private seeded = false;

  constructor(private readonly db: Db) {}

  ensureSeeded(): void {
    if (this.seeded) return;
    const countRow = this.db
      .prepare('SELECT COUNT(*) as c FROM camera_presets')
      .get() as unknown as { c: number };
    if ((countRow?.c ?? 0) === 0) {
      const now = Date.now();
      const stmt = this.db.prepare(
        `INSERT OR IGNORE INTO camera_presets (
          id, name, style, shot_size, lens_angle, movement_path, pacing,
          description, prompt_snippet, source, approved, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const preset of BUILTIN_CAMERA_PRESETS) {
        stmt.run(
          preset.id,
          preset.name,
          preset.style,
          preset.shotSize,
          preset.lensAngle,
          preset.movementPath,
          preset.pacing,
          preset.description,
          preset.promptSnippet,
          preset.source,
          preset.approved ? 1 : 0,
          now,
          now,
        );
      }
    }
    this.seeded = true;
  }

  list(filter: CameraListFilter = {}): CameraPreset[] {
    this.ensureSeeded();
    const rows = this.db
      .prepare('SELECT * FROM camera_presets ORDER BY style ASC, source ASC, name ASC')
      .all() as unknown as CameraPresetRow[];

    let items = rows.map(rowToPreset);
    if (!filter.includeUnapproved) {
      items = items.filter((item) => item.approved);
    }
    if (filter.style && filter.style !== 'all') {
      items = items.filter((item) => item.style === filter.style);
    }
    if (filter.query && filter.query.trim()) {
      const q = filter.query.trim().toLowerCase();
      items = items.filter(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          item.style.toLowerCase().includes(q) ||
          item.shotSize.toLowerCase().includes(q) ||
          item.lensAngle.toLowerCase().includes(q) ||
          item.movementPath.toLowerCase().includes(q) ||
          item.pacing.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q),
      );
    }
    return items;
  }

  get(id: string): CameraPreset | null {
    this.ensureSeeded();
    const row = this.db
      .prepare('SELECT * FROM camera_presets WHERE id = ?')
      .get(id) as unknown as CameraPresetRow | undefined;
    return row ? rowToPreset(row) : null;
  }

  save(input: CameraPresetInput): CameraPreset {
    this.ensureSeeded();
    const now = Date.now();
    const existing = input.id ? this.get(input.id) : null;
    const promptSnippet =
      input.promptSnippet?.trim() ||
      `${input.style.toLowerCase()} ${input.shotSize} shot, ${input.lensAngle}, ${input.movementPath} motion, ${input.pacing} pacing`;

    if (!existing) {
      const preset: CameraPreset = {
        id: input.id ?? `cam-${randomUUID()}`,
        name: input.name.trim(),
        style: input.style,
        shotSize: input.shotSize,
        lensAngle: input.lensAngle.trim(),
        movementPath: input.movementPath,
        pacing: input.pacing,
        description: input.description?.trim() ?? '',
        promptSnippet,
        source: input.source ?? 'user',
        approved: input.approved ?? true,
        createdAt: now,
        updatedAt: now,
      };
      this.db
        .prepare(
          `INSERT INTO camera_presets (
            id, name, style, shot_size, lens_angle, movement_path, pacing,
            description, prompt_snippet, source, approved, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          preset.id,
          preset.name,
          preset.style,
          preset.shotSize,
          preset.lensAngle,
          preset.movementPath,
          preset.pacing,
          preset.description,
          preset.promptSnippet,
          preset.source,
          preset.approved ? 1 : 0,
          preset.createdAt,
          preset.updatedAt,
        );
      return preset;
    }

    const updated: CameraPreset = {
      ...existing,
      name: input.name.trim(),
      style: input.style,
      shotSize: input.shotSize,
      lensAngle: input.lensAngle.trim(),
      movementPath: input.movementPath,
      pacing: input.pacing,
      description: input.description?.trim() ?? existing.description,
      promptSnippet,
      source: input.source ?? existing.source,
      approved: input.approved ?? existing.approved,
      updatedAt: now,
    };
    this.db
      .prepare(
        `UPDATE camera_presets SET
          name = ?, style = ?, shot_size = ?, lens_angle = ?, movement_path = ?,
          pacing = ?, description = ?, prompt_snippet = ?, source = ?, approved = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        updated.name,
        updated.style,
        updated.shotSize,
        updated.lensAngle,
        updated.movementPath,
        updated.pacing,
        updated.description,
        updated.promptSnippet,
        updated.source,
        updated.approved ? 1 : 0,
        updated.updatedAt,
        updated.id,
      );
    return updated;
  }

  delete(id: string): boolean {
    this.ensureSeeded();
    const info = this.db.prepare('DELETE FROM camera_presets WHERE id = ?').run(id);
    return Number(info.changes) > 0;
  }
}

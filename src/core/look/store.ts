// Durable "My styles": a name, a description, 1–6 reference images and the look
// knobs that go with them.
import type { Db } from '../db/sqlite';
import type { CaptionLook, LookEffects, LookGrade, MyStyle, MyStyleInput, WatermarkLook } from '../../shared/look';
import {
  DEFAULT_CAPTIONS,
  DEFAULT_EFFECTS,
  DEFAULT_GRADE,
  DEFAULT_WATERMARK,
  MAX_REFERENCE_IMAGES,
} from '../../shared/look';

interface StyleRow {
  id: string;
  name: string;
  description: string;
  prompt_suffix: string;
  reference_images: string | null;
  grade: string | null;
  effects: string | null;
  captions: string | null;
  watermark: string | null;
  created_at: number;
}

function parseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' ? ({ ...fallback, ...value } as T) : fallback;
  } catch {
    return fallback;
  }
}

function parseList(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
  } catch {
    return [];
  }
}

function toStyle(row: StyleRow): MyStyle {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    promptSuffix: row.prompt_suffix,
    referenceImages: parseList(row.reference_images).slice(0, MAX_REFERENCE_IMAGES),
    grade: parseJson<LookGrade>(row.grade, DEFAULT_GRADE),
    effects: parseJson<LookEffects>(row.effects, DEFAULT_EFFECTS),
    captions: parseJson<CaptionLook>(row.captions, DEFAULT_CAPTIONS),
    watermark: parseJson<WatermarkLook>(row.watermark, DEFAULT_WATERMARK),
    createdAt: row.created_at,
  };
}

export class MyStyleStore {
  constructor(private readonly db: Db) {}

  list(): MyStyle[] {
    const rows = this.db.prepare('SELECT * FROM my_styles ORDER BY created_at DESC').all() as unknown as StyleRow[];
    return rows.map(toStyle);
  }

  get(id: string): MyStyle | null {
    const row = this.db.prepare('SELECT * FROM my_styles WHERE id = ?').get(id) as unknown as StyleRow | undefined;
    return row ? toStyle(row) : null;
  }

  save(input: MyStyleInput, now = Date.now()): MyStyle {
    const id =
      input.id && input.id.trim()
        ? input.id.trim()
        : 'style-' + now.toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    const name = (input.name ?? '').trim() || 'Untitled style';
    const references = (input.referenceImages ?? []).filter((path) => Boolean(path)).slice(0, MAX_REFERENCE_IMAGES);
    const createdAt = this.get(id)?.createdAt ?? now;

    this.db
      .prepare(
        'INSERT INTO my_styles (id, name, description, prompt_suffix, reference_images, grade, effects, captions,' +
          ' watermark, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)' +
          ' ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description,' +
          '  prompt_suffix = excluded.prompt_suffix, reference_images = excluded.reference_images,' +
          '  grade = excluded.grade, effects = excluded.effects, captions = excluded.captions,' +
          '  watermark = excluded.watermark',
      )
      .run(
        id,
        name,
        (input.description ?? '').trim(),
        (input.promptSuffix ?? '').trim(),
        JSON.stringify(references),
        JSON.stringify(input.grade),
        JSON.stringify(input.effects),
        JSON.stringify(input.captions),
        JSON.stringify(input.watermark),
        createdAt,
      );

    return this.get(id) as MyStyle;
  }

  remove(id: string): void {
    this.db.prepare('DELETE FROM my_styles WHERE id = ?').run(id);
  }
}

// Settings normalisation for the Look tab. Anything read from disk or IPC goes
// through here, so a hand-edited settings.json cannot produce an invalid filter.
import type {
  CaptionLook,
  CaptionPosition,
  CaptionStyleId,
  GradeMode,
  GradeSwatch,
  LookEffects,
  LookGrade,
  LookSettings,
  LookVideoType,
  MyStyle,
  StylePresetId,
  WatermarkLook,
  WatermarkPosition,
} from '../../shared/look';
import {
  CAPTION_STYLE_IDS,
  DEFAULT_CAPTIONS,
  DEFAULT_EFFECTS,
  DEFAULT_GRADE,
  DEFAULT_LOOK,
  DEFAULT_WATERMARK,
  LOOK_VIDEO_TYPES,
  MAX_REFERENCE_IMAGES,
  WATERMARK_POSITIONS,
} from '../../shared/look';
import { STYLE_PRESETS } from './presets';

function num(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function color(value: unknown, fallback: string): string {
  const text = str(value).trim();
  return /^#[0-9a-f]{6}$/i.test(text) ? text.toLowerCase() : fallback;
}

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

const GRADE_MODES: readonly GradeMode[] = ['off', 'auto', 'custom', 'reference'];
const CAPTION_POSITIONS: readonly CaptionPosition[] = ['top', 'middle', 'bottom'];

export function normalizeSwatch(raw: unknown): GradeSwatch | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const r = num(value.r, Number.NaN, 0, 255);
  const g = num(value.g, Number.NaN, 0, 255);
  const b = num(value.b, Number.NaN, 0, 255);
  if (![r, g, b].every((n) => Number.isFinite(n))) return null;
  return { r: Math.round(r), g: Math.round(g), b: Math.round(b) };
}

export function normalizeGrade(raw: unknown): LookGrade {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_GRADE };
  const value = raw as Record<string, unknown>;
  return {
    mode: pick(value.mode, GRADE_MODES, DEFAULT_GRADE.mode),
    videoType: pick<LookVideoType>(value.videoType, LOOK_VIDEO_TYPES, DEFAULT_GRADE.videoType),
    brightness: num(value.brightness, DEFAULT_GRADE.brightness, -0.3, 0.3),
    contrast: num(value.contrast, DEFAULT_GRADE.contrast, 0.5, 1.6),
    saturation: num(value.saturation, DEFAULT_GRADE.saturation, 0, 2),
    temperature: num(value.temperature, DEFAULT_GRADE.temperature, -1, 1),
    tint: num(value.tint, DEFAULT_GRADE.tint, -1, 1),
    referencePath: str(value.referencePath).trim() || null,
    referenceSwatch: normalizeSwatch(value.referenceSwatch),
  };
}

export function normalizeEffects(raw: unknown): LookEffects {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_EFFECTS };
  const value = raw as Record<string, unknown>;
  return {
    grain: Math.round(num(value.grain, 0, 0, 40)),
    vignette: num(value.vignette, 0, 0, 1),
    letterbox: num(value.letterbox, 0, 0, 0.2),
  };
}

export function normalizeCaptions(raw: unknown): CaptionLook {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_CAPTIONS };
  const value = raw as Record<string, unknown>;
  return {
    enabled: bool(value.enabled, DEFAULT_CAPTIONS.enabled),
    style: pick<CaptionStyleId>(value.style, CAPTION_STYLE_IDS, DEFAULT_CAPTIONS.style),
    font: str(value.font, DEFAULT_CAPTIONS.font).trim() || DEFAULT_CAPTIONS.font,
    sizePct: num(value.sizePct, DEFAULT_CAPTIONS.sizePct, 2, 12),
    position: pick(value.position, CAPTION_POSITIONS, DEFAULT_CAPTIONS.position),
    color: color(value.color, DEFAULT_CAPTIONS.color),
    highlightColor: color(value.highlightColor, DEFAULT_CAPTIONS.highlightColor),
    backgroundColor: color(value.backgroundColor, DEFAULT_CAPTIONS.backgroundColor),
    backgroundOpacity: num(value.backgroundOpacity, DEFAULT_CAPTIONS.backgroundOpacity, 0, 1),
    outlineColor: color(value.outlineColor, DEFAULT_CAPTIONS.outlineColor),
    outlineWidth: num(value.outlineWidth, DEFAULT_CAPTIONS.outlineWidth, 0, 6),
    uppercase: bool(value.uppercase, DEFAULT_CAPTIONS.uppercase),
    maxWords: Math.round(num(value.maxWords, DEFAULT_CAPTIONS.maxWords, 1, 8)),
  };
}

export function normalizeWatermark(raw: unknown): WatermarkLook {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_WATERMARK };
  const value = raw as Record<string, unknown>;
  return {
    enabled: bool(value.enabled, DEFAULT_WATERMARK.enabled),
    kind: value.kind === 'logo' ? 'logo' : 'text',
    text: str(value.text, DEFAULT_WATERMARK.text).slice(0, 120),
    logoPath: str(value.logoPath).trim() || null,
    position: pick<WatermarkPosition>(value.position, WATERMARK_POSITIONS, DEFAULT_WATERMARK.position),
    sizePct: num(value.sizePct, DEFAULT_WATERMARK.sizePct, 2, 25),
    opacity: num(value.opacity, DEFAULT_WATERMARK.opacity, 0, 1),
    marginPct: num(value.marginPct, DEFAULT_WATERMARK.marginPct, 0, 20),
    color: color(value.color, DEFAULT_WATERMARK.color),
    font: str(value.font, DEFAULT_WATERMARK.font).trim() || DEFAULT_WATERMARK.font,
  };
}

export function normalizeLook(raw: unknown): LookSettings {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_LOOK,
      grade: { ...DEFAULT_GRADE },
      effects: { ...DEFAULT_EFFECTS },
      captions: { ...DEFAULT_CAPTIONS },
      watermark: { ...DEFAULT_WATERMARK },
    };
  }
  const value = raw as Record<string, unknown>;
  const known = new Set(STYLE_PRESETS.map((entry) => entry.id));
  const preset =
    value.preset === 'custom' || (typeof value.preset === 'string' && known.has(value.preset))
      ? (value.preset as StylePresetId)
      : DEFAULT_LOOK.preset;
  return {
    version: 1,
    preset,
    grade: normalizeGrade(value.grade),
    effects: normalizeEffects(value.effects),
    captions: normalizeCaptions(value.captions),
    watermark: normalizeWatermark(value.watermark),
  };
}

/** Coerce a stored "My style" row (or an IPC payload) into a valid MyStyle. */
export function normalizeMyStyle(raw: unknown): MyStyle | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const id = str(value.id).trim();
  const name = str(value.name).trim();
  if (!id || !name) return null;
  const references = Array.isArray(value.referenceImages)
    ? value.referenceImages.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : [];
  return {
    id,
    name: name.slice(0, 80),
    description: str(value.description).slice(0, 500),
    promptSuffix: str(value.promptSuffix).slice(0, 400),
    referenceImages: references.slice(0, MAX_REFERENCE_IMAGES),
    grade: normalizeGrade(value.grade),
    effects: normalizeEffects(value.effects),
    captions: normalizeCaptions(value.captions),
    watermark: normalizeWatermark(value.watermark),
    createdAt: num(value.createdAt, Date.now(), 0, Number.MAX_SAFE_INTEGER),
  };
}

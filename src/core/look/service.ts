// Resolves the stored Look settings (plus an optional "My style") into the
// concrete values the timeline needs. Pure: font-file lookup and frame sampling
// are injected, so the panel and the worker can never disagree.
import type { LookSettings, MyStyle } from '../../shared/look';
import { DEFAULT_LOOK, MAX_REFERENCE_IMAGES } from '../../shared/look';
import type { TimelineLook } from '../../shared/timeline';
import { resolveGrade } from './grade';
import { clampEffects } from './effects';
import { normalizeLook, normalizeMyStyle } from './schema';

export interface ResolveLookDeps {
  /** Absolute path of an installed font file for the given family, or null. */
  fontFile?(family: string): string | null;
  /** True when the file exists (used to drop a stale logo path). */
  exists?(path: string): boolean;
}

export interface ResolvedLook {
  look: TimelineLook;
  /** Warnings worth showing in the panel (never fatal). */
  warnings: string[];
  /** Human sentence explaining the grade, for the panel. */
  gradeReason: string;
  /** Reference images that will be sent with scene prompts, if any. */
  referenceImages: string[];
}

/** Resolve settings into the timeline shape. */
export function resolveLook(
  settings: LookSettings | null | undefined,
  options: { myStyle?: MyStyle | null; deps?: ResolveLookDeps } = {},
): ResolvedLook {
  const deps = options.deps ?? {};
  const warnings: string[] = [];
  const base = normalizeLook(settings ?? DEFAULT_LOOK);
  const style = options.myStyle ? (normalizeMyStyle(options.myStyle) ?? null) : null;

  // A saved style overrides the knobs it carries, so picking it is one click.
  const gradeInput = style ? style.grade : base.grade;
  const effects = clampEffects(style ? style.effects : base.effects);
  const captions = style ? style.captions : base.captions;
  const watermarkInput = style ? style.watermark : base.watermark;

  const resolved = resolveGrade(gradeInput);

  const watermark = watermarkInput.enabled
    ? {
        ...watermarkInput,
        logoPath: watermarkInput.logoPath ?? null,
      }
    : null;

  let logoPath: string | null = null;
  if (watermark?.kind === 'logo') {
    if (!watermark.logoPath) warnings.push('The watermark has no logo file: pick a PNG.');
    else if (deps.exists && !deps.exists(watermark.logoPath)) {
      warnings.push('The watermark logo is missing on disk: ' + watermark.logoPath);
    } else logoPath = watermark.logoPath;
  }

  let watermarkFontFile: string | null = null;
  if (watermark?.kind === 'text') {
    watermarkFontFile = deps.fontFile?.(watermark.font) ?? null;
    if (!watermarkFontFile) {
      warnings.push('No font file found for "' + watermark.font + '": the system default is used.');
    }
  }

  const captionFontFile = deps.fontFile?.(captions.font) ?? null;
  if (!captionFontFile) warnings.push('No font file found for "' + captions.font + '": the default font is used.');

  const referenceImages = (style?.referenceImages ?? [])
    .filter((path) => (deps.exists ? deps.exists(path) : true))
    .slice(0, MAX_REFERENCE_IMAGES);

  const look: TimelineLook = {
    grade: resolved.knobs,
    effects,
    captions,
    watermark,
    logoPath,
    captionFontFile,
    watermarkFontFile,
  };

  return { look, warnings, gradeReason: resolved.reason, referenceImages };
}

/** Prompt language a saved style adds to every scene prompt. */
export function stylePromptSuffix(style: MyStyle | null | undefined): string {
  if (!style) return '';
  const description = (style.description ?? '').trim();
  const suffix = (style.promptSuffix ?? '').trim();
  return [suffix, description].filter(Boolean).join(' ');
}

/**
 * The ten-sample gate result in a form the API can send to the renderer: the
 * preset list only contains presets that passed.
 */
export interface PresetView {
  id: string;
  labelKey: string;
  ledeKey: string;
  samples: number;
}

export function referenceFolder(projectId: string): string {
  const safe = projectId.replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 80) || 'project';
  return 'look/' + safe;
}

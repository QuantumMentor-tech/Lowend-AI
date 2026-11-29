// Colour grade and reference-frame colour sampling: resolves the user's choice
// (off / auto by video type / custom / matched from a reference frame) into one
// set of knobs, then into an FFmpeg filter chain. Pure maths plus string
// building, so it is fully unit-testable.
import type { GradeKnobs, GradeSwatch, LookGrade, LookVideoType } from '../../shared/look';

/** Grade each video type gets in `auto` mode. */
export const AUTO_GRADES: Record<LookVideoType, GradeKnobs> = {
  sleep: { brightness: 0.03, contrast: 0.94, saturation: 0.92, temperature: -0.14, tint: 0.04 },
  story: { brightness: 0.02, contrast: 1.12, saturation: 1.02, temperature: 0.16, tint: -0.03 },
  horror: { brightness: -0.05, contrast: 1.28, saturation: 0.8, temperature: -0.22, tint: -0.06 },
  vertical: { brightness: 0.04, contrast: 1.16, saturation: 1.2, temperature: 0.08, tint: 0.02 },
  kids: { brightness: 0.08, contrast: 0.96, saturation: 1.26, temperature: 0.2, tint: 0.08 },
  documentary: { brightness: 0.01, contrast: 1.04, saturation: 1.0, temperature: 0.02, tint: 0 },
};

export const NEUTRAL_GRADE: GradeKnobs = {
  brightness: 0,
  contrast: 1,
  saturation: 1,
  temperature: 0,
  tint: 0,
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function clampGrade(knobs: GradeKnobs): GradeKnobs {
  return {
    brightness: clamp(knobs.brightness, -0.3, 0.3),
    contrast: clamp(knobs.contrast, 0.5, 1.6),
    saturation: clamp(knobs.saturation, 0, 2),
    temperature: clamp(knobs.temperature, -1, 1),
    tint: clamp(knobs.tint, -1, 1),
  };
}

/** Colour temperature of a swatch: > 0 warm (more red than blue). */
export function swatchTemperature(swatch: GradeSwatch): number {
  const total = Math.max(1, swatch.r + swatch.g + swatch.b);
  return clamp(((swatch.r - swatch.b) / total) * 3, -1, 1);
}

/** Green/magenta balance of a swatch. */
export function swatchTint(swatch: GradeSwatch): number {
  const total = Math.max(1, swatch.r + swatch.g + swatch.b);
  return clamp((((swatch.r + swatch.b) / 2 - swatch.g) / total) * 3, -1, 1);
}

/**
 * Knobs for a reference frame: shift the picture towards the frame's own colour
 * and contrast, never more than half way (a reference is a hint, not a filter).
 */
export function gradeFromSwatch(swatch: GradeSwatch): GradeKnobs {
  const luminance = (swatch.r * 0.299 + swatch.g * 0.587 + swatch.b * 0.114) / 255;
  return clampGrade({
    brightness: clamp((luminance - 0.5) * 0.5, -0.12, 0.12),
    contrast: clamp(1 + (luminance - 0.5) * 0.25, 0.9, 1.2),
    saturation: 1,
    temperature: swatchTemperature(swatch) * 0.5,
    tint: swatchTint(swatch) * 0.5,
  });
}

/**
 * Average colour of a decoded frame. `channels` is 3 (RGB) or 4; `swapRedBlue`
 * is for buffers whose first channel is blue, `alphaFirst` for ARGB/BGRA.
 */
export function averageSwatch(
  pixels: ArrayLike<number>,
  channels: 3 | 4,
  options: { swapRedBlue?: boolean; alphaFirst?: boolean } = {},
): GradeSwatch | null {
  const step = channels;
  let r = 0;
  let g = 0;
  let b = 0;
  let count = 0;
  for (let i = 0; i + step <= pixels.length; i += step) {
    const offset = options.alphaFirst ? 1 : 0;
    const first = pixels[i + offset];
    const second = pixels[i + offset + 1];
    const third = pixels[i + offset + 2];
    if (!Number.isFinite(first) || !Number.isFinite(second) || !Number.isFinite(third)) continue;
    if (options.swapRedBlue) {
      b += first;
      g += second;
      r += third;
    } else {
      r += first;
      g += second;
      b += third;
    }
    count += 1;
  }
  if (count === 0) return null;
  return { r: Math.round(r / count), g: Math.round(g / count), b: Math.round(b / count) };
}

export interface ResolvedGrade {
  knobs: GradeKnobs;
  /** True when the grade is a no-op and no filter is emitted. */
  neutral: boolean;
  reason: string;
}

function isNeutral(knobs: GradeKnobs): boolean {
  return (
    Math.abs(knobs.brightness) < 0.001 &&
    Math.abs(knobs.contrast - 1) < 0.001 &&
    Math.abs(knobs.saturation - 1) < 0.001 &&
    Math.abs(knobs.temperature) < 0.001 &&
    Math.abs(knobs.tint) < 0.001
  );
}

/** Resolve every grade mode into concrete knobs. */
export function resolveGrade(grade: LookGrade | null | undefined): ResolvedGrade {
  if (!grade || grade.mode === 'off') {
    return { knobs: { ...NEUTRAL_GRADE }, neutral: true, reason: 'Grade off.' };
  }
  if (grade.mode === 'auto') {
    return {
      knobs: { ...AUTO_GRADES[grade.videoType] },
      neutral: false,
      reason: 'Automatic grade for "' + grade.videoType + '" videos.',
    };
  }
  if (grade.mode === 'reference') {
    if (grade.referenceSwatch) {
      return {
        knobs: gradeFromSwatch(grade.referenceSwatch),
        neutral: false,
        reason: 'Matched the colour of the reference frame.',
      };
    }
    return {
      knobs: { ...AUTO_GRADES[grade.videoType] },
      neutral: false,
      reason: 'No reference frame measured yet: using the automatic grade.',
    };
  }
  const knobs = clampGrade(grade);
  return { knobs, neutral: isNeutral(knobs), reason: 'Custom grade.' };
}

function fixed(value: number, digits = 3): string {
  return Number(value.toFixed(digits)).toString();
}

/** FFmpeg filter for one set of knobs (empty string when neutral). */
export function gradeFilter(knobs: GradeKnobs): string {
  const k = clampGrade(knobs);
  if (isNeutral(k)) return '';

  const parts = [
    'eq=brightness=' + fixed(k.brightness) + ':contrast=' + fixed(k.contrast) + ':saturation=' + fixed(k.saturation),
  ];
  // Warm/cool through shadows and midtones; tint through green/magenta.
  if (Math.abs(k.temperature) >= 0.005) {
    const warm = k.temperature * 0.18;
    parts.push(
      'colorbalance=rs=' +
        fixed(warm) +
        ':bs=' +
        fixed(-warm) +
        ':rm=' +
        fixed(warm * 0.6) +
        ':bm=' +
        fixed(-warm * 0.6),
    );
  }
  if (Math.abs(k.tint) >= 0.005) {
    const tint = k.tint * 0.12;
    parts.push('colorbalance=gs=' + fixed(-tint) + ':gm=' + fixed(-tint * 0.6));
  }
  return parts.join(',');
}

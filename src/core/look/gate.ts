// Ship gate for style presets. A preset is only offered in the UI when this
// automated check passes, so a broken preset can never reach the Look tab.
//
// The gate is deliberately mechanical: it renders the preset's ten sample
// prompts into final prompts and compiles the preset's look into FFmpeg filter
// chains, then checks the result is valid, style-specific and stable.
import type { CaptionLook, LookEffects } from '../../shared/look';
import { DEFAULT_CAPTIONS, DEFAULT_EFFECTS } from '../../shared/look';
import { gradeFilter, resolveGrade } from './grade';
import { buildAss, captionCues } from './captions';
import { effectsFilter } from './effects';
import { STYLE_PRESETS, stylePrompt, type StylePreset } from './presets';
import type { CaptionWord } from '../../shared/timeline';

export const SAMPLES_PER_PRESET = 10;

export interface PresetCheck {
  id: string;
  ok: boolean;
  /** Problems found; empty when ok. */
  problems: string[];
  /** Sample prompts that rendered correctly. */
  passed: number;
  total: number;
}

const SAMPLE_WORDS: CaptionWord[] = [
  { text: 'the', start: 0, end: 0.25 },
  { text: 'night', start: 0.25, end: 0.6 },
  { text: 'was', start: 0.6, end: 0.8 },
  { text: 'quiet', start: 0.8, end: 1.3 },
];

const SIZE = { width: 1920, height: 1080 };

/** Compile one preset into everything the renderer would use. */
function compilePreset(
  preset: StylePreset,
  prompt: string,
): { prompt: string; grade: string; effects: string; captions: string } {
  const look = {
    grade: {
      mode: 'auto' as const,
      videoType: preset.videoType,
      brightness: preset.grade.brightness,
      contrast: preset.grade.contrast,
      saturation: preset.grade.saturation,
      temperature: preset.grade.temperature,
      tint: preset.grade.tint,
      referencePath: null,
      referenceSwatch: null,
    },
    effects: preset.effects,
    captions: preset.captions,
  };
  const resolved = resolveGrade(look.grade);
  const grade = gradeFilter(resolved.knobs);
  const effects = effectsFilter(look.effects, SIZE);
  const captions = buildAss(captionCues(SAMPLE_WORDS, preset.captions.maxWords), preset.captions, SIZE);
  return { prompt, grade, effects, captions };
}

/** Words the prompt must carry to prove the style language reached the model. */
function styleMarkers(preset: StylePreset): string[] {
  return preset.promptSuffix
    .split(/[,.]/)
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part.length > 4)
    .slice(0, 2);
}

/**
 * Check one preset against ten sample prompts. Any failure means the preset is
 * not shipped (the UI filters it out and a test fails).
 */
export function checkPreset(preset: StylePreset): PresetCheck {
  const problems: string[] = [];
  const total = SAMPLES_PER_PRESET;
  const samples = preset.samplePrompts;

  if (samples.length !== total) problems.push('expected ' + total + ' sample prompts, found ' + samples.length);
  if (new Set(samples.map((s) => s.trim().toLowerCase())).size !== samples.length) {
    problems.push('sample prompts contain duplicates');
  }
  if (samples.some((sample) => sample.trim().length < 8)) problems.push('a sample prompt is too short');

  const markers = styleMarkers(preset);
  if (markers.length === 0) problems.push('the preset has no style prompt language');

  let passed = 0;
  for (const sample of samples) {
    const rendered = stylePrompt(sample, preset, { aspect: '16:9' });
    const again = stylePrompt(sample, preset, { aspect: '16:9' });
    const compiled = compilePreset(preset, rendered);

    const ok =
      rendered.includes(sample.trim()) &&
      rendered === again &&
      markers.every((marker) => rendered.toLowerCase().includes(marker)) &&
      compiled.grade.length > 0 &&
      compiled.captions.startsWith('[Script Info]') &&
      compiled.captions.includes('Style: Caption') &&
      compiled.captions.includes('Dialogue: 0,') &&
      !compiled.prompt.includes('  ');
    if (ok) passed += 1;
    else problems.push('sample "' + sample.slice(0, 40) + '" did not render correctly');
  }

  return { id: preset.id, ok: problems.length === 0 && passed === total, problems, passed, total };
}

/** Every preset, checked. The UI ships only the ones with `ok: true`. */
export function checkAllPresets(presets: readonly StylePreset[] = STYLE_PRESETS): PresetCheck[] {
  return presets.map(checkPreset);
}

/** Presets that passed the gate. */
export function shippedPresets(presets: readonly StylePreset[] = STYLE_PRESETS): StylePreset[] {
  const results = new Map(checkAllPresets(presets).map((check) => [check.id, check.ok]));
  return presets.filter((preset) => results.get(preset.id));
}

/** Fill defaults so a stored or partial look always has every field. */
export function completeLook(look: { effects?: Partial<LookEffects> | null; captions?: Partial<CaptionLook> | null }): {
  effects: LookEffects;
  captions: CaptionLook;
} {
  return {
    effects: { ...DEFAULT_EFFECTS, ...(look.effects ?? {}) },
    captions: { ...DEFAULT_CAPTIONS, ...(look.captions ?? {}) },
  };
}

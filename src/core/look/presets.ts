// The six shipped style presets. A preset is only shipped if the automated gate
// (see gate.ts and tests/core/look.test.ts) passes: ten sample prompts must
// produce a valid, style-specific prompt and the resolved filter chain must
// compile. Presets therefore carry their own samples.
import type { CaptionLook, GradeKnobs, LookEffects, LookVideoType, StylePresetId } from '../../shared/look';
import { DEFAULT_CAPTIONS, DEFAULT_EFFECTS } from '../../shared/look';

export interface StylePreset {
  id: StylePresetId;
  /** i18n key for the display name. */
  labelKey: string;
  /** One-line description shown under the name. */
  ledeKey: string;
  /** Prompt language appended to every scene prompt. */
  promptSuffix: string;
  /** Colour grade the preset applies. */
  grade: GradeKnobs;
  videoType: LookVideoType;
  effects: LookEffects;
  captions: CaptionLook;
  /** Ten prompts used by the gate test. Never empty, never duplicated. */
  samplePrompts: string[];
}

const cinematic: StylePreset = {
  id: 'cinematic',
  labelKey: 'look.preset.cinematic',
  ledeKey: 'look.preset.cinematic.lede',
  promptSuffix:
    'Cinematic film still, anamorphic framing, soft key light, teal and amber grade, shallow depth of field.',
  grade: { brightness: 0.02, contrast: 1.14, saturation: 0.96, temperature: 0.18, tint: -0.04 },
  videoType: 'story',
  effects: { grain: 8, vignette: 0.35, letterbox: 0.06 },
  captions: { ...DEFAULT_CAPTIONS, style: 'cinematic', sizePct: 4.8, uppercase: true },
  samplePrompts: [
    'a lighthouse in heavy fog at dusk',
    'an old fisherman mending a net on a wooden pier',
    'a child holding a paper boat at the water edge',
    'rain running down a kitchen window at night',
    'a narrow street with wet cobblestones and warm lamps',
    'a woman reading by a single candle',
    'a train crossing an empty plain at sunrise',
    'a forest path with light shafts through the trees',
    'a hand turning the page of an old book',
    'a storm gathering over a small coastal town',
  ],
};

const storybook: StylePreset = {
  id: 'storybook',
  labelKey: 'look.preset.storybook',
  ledeKey: 'look.preset.storybook.lede',
  promptSuffix:
    'Warm children storybook illustration, soft gouache textures, rounded shapes, gentle pastel palette, no harsh shadows.',
  grade: { brightness: 0.06, contrast: 0.98, saturation: 1.18, temperature: 0.24, tint: 0.05 },
  videoType: 'kids',
  effects: { grain: 0, vignette: 0.12, letterbox: 0 },
  captions: { ...DEFAULT_CAPTIONS, style: 'pill', sizePct: 6.2, font: 'Verdana', highlightColor: '#ffe066' },
  samplePrompts: [
    'a small fox sleeping in a burrow',
    'a moonlit garden with fireflies',
    'a teddy bear having tea with a rabbit',
    'a child waving from a treehouse',
    'a friendly giant bending down to say hello',
    'ducklings following their mother across a pond',
    'a star falling into a quiet village',
    'a boat made of leaves floating downstream',
    'a kitten curled up beside a lantern',
    'a rainbow over a green hill with sheep',
  ],
};

const noir: StylePreset = {
  id: 'noir',
  labelKey: 'look.preset.noir',
  ledeKey: 'look.preset.noir.lede',
  promptSuffix:
    'High contrast black and white noir, hard side lighting, deep shadows, smoke in the air, 1940s film grain.',
  grade: { brightness: -0.04, contrast: 1.38, saturation: 0, temperature: -0.1, tint: 0 },
  videoType: 'horror',
  effects: { grain: 18, vignette: 0.6, letterbox: 0.08 },
  captions: { ...DEFAULT_CAPTIONS, style: 'outline', color: '#f5f5f5', sizePct: 5, outlineWidth: 2 },
  samplePrompts: [
    'a detective standing under a single street lamp',
    'a shadowed figure in a doorway',
    'a desk with a smoking ashtray and a revolver',
    'a car parked in an empty lot at night',
    'a staircase lit by one bare bulb',
    'a woman looking out of a venetian blind',
    'a hand holding a crumpled letter',
    'an alley with wet bricks and a distant sign',
    'a phone booth in the rain',
    'a man walking away into thick fog',
  ],
};

const pastel: StylePreset = {
  id: 'pastel',
  labelKey: 'look.preset.pastel',
  ledeKey: 'look.preset.pastel.lede',
  promptSuffix:
    'Soft pastel photography, airy light, low contrast, pale peach and mint palette, clean minimal composition.',
  grade: { brightness: 0.1, contrast: 0.9, saturation: 1.06, temperature: 0.1, tint: 0.12 },
  videoType: 'vertical',
  effects: { grain: 0, vignette: 0, letterbox: 0 },
  captions: { ...DEFAULT_CAPTIONS, style: 'minimal', sizePct: 5, backgroundColor: '#ffffff' },
  samplePrompts: [
    'a single peony in a glass vase',
    'a breakfast table with fresh fruit',
    'a bicycle leaning on a pale wall',
    'a girl in a linen dress in a meadow',
    'a cup of coffee beside an open notebook',
    'a balcony with white curtains moving in the wind',
    'a cat asleep on a sunlit windowsill',
    'a hand holding a small shell on the beach',
    'a quiet street with pastel houses',
    'a stack of books with a small plant on top',
  ],
};

const documentary: StylePreset = {
  id: 'documentary',
  labelKey: 'look.preset.documentary',
  ledeKey: 'look.preset.documentary.lede',
  promptSuffix:
    'Natural documentary photography, available light, true-to-life colour, reportage framing, no stylisation.',
  grade: { brightness: 0.01, contrast: 1.04, saturation: 1.02, temperature: 0.02, tint: 0 },
  videoType: 'documentary',
  effects: { grain: 4, vignette: 0.1, letterbox: 0 },
  captions: { ...DEFAULT_CAPTIONS, style: 'boxed', sizePct: 4.6, backgroundOpacity: 0.7 },
  samplePrompts: [
    'a farmer inspecting wheat in a field',
    'a city market at noon',
    'scientists working in a laboratory',
    'a classroom with children raising hands',
    'a river with a hydroelectric dam',
    'workers on a factory floor',
    'a sunrise over a fishing harbour',
    'an old map spread on a table',
    'a herd of elephants crossing a road',
    'a crowd listening to a speaker in a square',
  ],
};

const retro: StylePreset = {
  id: 'retro',
  labelKey: 'look.preset.retro',
  ledeKey: 'look.preset.retro.lede',
  promptSuffix: 'Vintage 35mm film look, warm faded colours, visible grain, slight halation, 1970s colour science.',
  grade: { brightness: 0.03, contrast: 1.08, saturation: 0.9, temperature: 0.3, tint: -0.12 },
  videoType: 'story',
  effects: { grain: 24, vignette: 0.3, letterbox: 0 },
  captions: { ...DEFAULT_CAPTIONS, style: 'bold-pop', sizePct: 6, highlightColor: '#ff9f1c' },
  samplePrompts: [
    'a camper van on a desert road',
    'a roller disco in a small town',
    'a family posing beside a station wagon',
    'a motel sign glowing at night',
    'a picnic blanket with an old radio',
    'a boy on a bicycle with a paper route',
    'a diner counter with red stools',
    'a fairground wheel against a sunset',
    'a living room with a shag rug and a console TV',
    'a pair of sunglasses on a car dashboard',
  ],
};

export const STYLE_PRESETS: readonly StylePreset[] = [cinematic, storybook, noir, pastel, documentary, retro];

export function getStylePreset(id: string | null | undefined): StylePreset | null {
  return STYLE_PRESETS.find((preset) => preset.id === id) ?? null;
}

export interface PresetPromptOptions {
  aspect?: '16:9' | '9:16' | '1:1';
  /** A saved "My style" suffix, applied after the preset's own language. */
  extra?: string | null;
}

/**
 * Style-aware prompt. The style language comes first so a model weights it, then
 * the subject, then the framing guidance. Deterministic and idempotent: applying
 * it twice never doubles the suffix.
 */
export function stylePrompt(core: string, preset: StylePreset, options: PresetPromptOptions = {}): string {
  const style = preset.promptSuffix.trim();
  let subject = core.trim() || 'a quiet establishing shot';
  // Applying the style to an already-styled prompt must not double the language.
  if (style && subject.toLowerCase().startsWith(style.toLowerCase())) {
    subject = subject
      .slice(style.length)
      .trim()
      .replace(/^[,.]\s*/, '');
  }
  const extra = (options.extra ?? '').trim();
  const framing =
    options.aspect === '9:16'
      ? 'Vertical 9:16 composition, subject centred with headroom.'
      : options.aspect === '1:1'
        ? 'Square composition.'
        : 'Widescreen 16:9 composition.';
  const parts = [style, extra, subject + '.', framing, 'No text, no watermark, no collage.'];
  return parts
    .filter(Boolean)
    .map((part) => (part.endsWith('.') ? part : part + '.'))
    .join(' ')
    .replace(/\.\.+/g, '.');
}

/** Effects/captions a preset contributes, with defaults filled in. */
export function presetLook(preset: StylePreset): {
  grade: GradeKnobs;
  effects: LookEffects;
  captions: CaptionLook;
} {
  return {
    grade: { ...preset.grade },
    effects: { ...DEFAULT_EFFECTS, ...preset.effects },
    captions: { ...DEFAULT_CAPTIONS, ...preset.captions },
  };
}

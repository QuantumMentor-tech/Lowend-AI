// Original, neutral style library. Every preset carries ten sample prompts and
// must pass the automated look gate before it ships in the UI.
import type { CaptionLook, GradeKnobs, LookEffects, LookVideoType, StylePresetId } from '../../shared/look';
import { DEFAULT_CAPTIONS, DEFAULT_EFFECTS } from '../../shared/look';

export type StyleGroup = 'Anime' | '3D' | 'Cartoon' | 'Realistic' | 'Horror' | 'Art' | 'My styles';

export interface StylePreset {
  id: StylePresetId;
  name: string;
  group: StyleGroup;
  /** Kept for older UI keys; new styles use `name`. */
  labelKey?: string;
  ledeKey?: string;
  promptSuffix: string;
  negativePrompt: string;
  colourGradeHint: string;
  grade: GradeKnobs;
  videoType: LookVideoType;
  effects: LookEffects;
  captions: CaptionLook;
  samplePrompts: string[];
  /** Filled after “Paint” in Setup > Style previews. */
  previewImage?: string | null;
}

const SAMPLE_SUBJECTS = [
  'a quiet forest clearing at dawn',
  'a lighthouse in heavy fog',
  'a child holding a paper boat',
  'a busy night market',
  'an astronaut in a silent station',
  'a cat on a windowsill',
  'a train crossing an empty plain',
  'a detective under a street lamp',
  'a dancer in an empty theatre',
  'a storm over a coastal town',
];

interface Definition {
  id: string;
  name: string;
  group: StyleGroup;
  suffix: string;
  negative: string;
  gradeHint: string;
  grade: GradeKnobs;
  videoType?: LookVideoType;
  effects?: Partial<LookEffects>;
  captions?: Partial<CaptionLook>;
}

const D = (
  id: string,
  name: string,
  group: StyleGroup,
  suffix: string,
  negative: string,
  gradeHint: string,
  grade: GradeKnobs,
  videoType: LookVideoType = 'story',
  effects: Partial<LookEffects> = {},
): Definition => ({ id, name, group, suffix, negative, gradeHint, grade, videoType, effects });

const DEFINITIONS: Definition[] = [
  // Anime
  D('soft_anime_movie', 'Soft anime movie', 'Anime', 'Soft anime movie still, clean line art, painted skies, gentle rim light, expressive faces.', 'photorealistic, 3d render, harsh outlines, text, watermark', 'Warm pastel highlights, soft cyan shadows.', { brightness: 0.04, contrast: 1.02, saturation: 1.12, temperature: 0.12, tint: 0.04 }, 'story'),
  D('hand_painted_anime', 'Hand-painted anime', 'Anime', 'Hand-painted anime background art, visible brush texture, layered clouds, warm nostalgia.', 'flat vector, 3d render, photographic, text, watermark', 'Golden warmth, muted greens and dusty blues.', { brightness: 0.03, contrast: 0.98, saturation: 1.06, temperature: 0.2, tint: 0.03 }, 'story'),
  D('neon_mecha_anime', 'Neon mecha anime', 'Anime', 'Neon mecha anime, angular machinery, glowing panels, rain-slick city, dramatic perspective.', 'soft pastel, cute, photorealistic, text, watermark', 'Electric cyan and magenta with deep navy blacks.', { brightness: -0.02, contrast: 1.25, saturation: 1.3, temperature: -0.18, tint: 0.12 }, 'story'),
  D('pastel_shojo_manga', 'Pastel shojo manga', 'Anime', 'Pastel shojo manga illustration, delicate ink lines, floral screentone, sparkling eyes.', 'horror, gritty, 3d render, text, watermark', 'Powder pink, lilac and cream with lifted blacks.', { brightness: 0.08, contrast: 0.9, saturation: 1.18, temperature: 0.14, tint: 0.18 }, 'kids'),
  D('ink_anime_action', 'Ink anime action', 'Anime', 'Ink anime action frame, bold speed lines, high contrast shadows, dynamic pose, limited palette.', 'soft pastel, static, 3d render, text, watermark', 'Near-black ink with a single hot accent color.', { brightness: -0.04, contrast: 1.4, saturation: 1.1, temperature: -0.06, tint: 0.02 }, 'story'),
  D('cozy_slice_anime', 'Cozy slice-of-life anime', 'Anime', 'Cozy slice-of-life anime, warm interiors, soft window light, gentle everyday detail.', 'action, horror, high contrast, text, watermark', 'Honey light, warm wood and soft sage.', { brightness: 0.07, contrast: 0.96, saturation: 1.08, temperature: 0.24, tint: 0.06 }, 'kids'),

  // 3D
  D('clay_figures', 'Clay figures', '3D', 'Stop-motion clay figures, fingerprint texture, tiny practical set, soft studio light.', 'photorealistic, anime, flat vector, text, watermark', 'Warm neutral clay tones with soft shadows.', { brightness: 0.04, contrast: 1.04, saturation: 1.02, temperature: 0.16, tint: 0.02 }, 'kids', { grain: 4, vignette: 0.16, letterbox: 0 }),
  D('toy_plastic_render', 'Toy plastic render', '3D', 'Glossy toy plastic render, rounded forms, bright studio reflections, macro lens.', 'matte, gritty, photorealistic skin, text, watermark', 'Candy colors with crisp white highlights.', { brightness: 0.06, contrast: 1.12, saturation: 1.2, temperature: 0.04, tint: 0.06 }, 'kids'),
  D('soft_felt_puppets', 'Soft felt puppets', '3D', 'Needle-felt puppets, fuzzy fibers, handmade seams, warm miniature stage.', 'metal, glossy, photorealistic, text, watermark', 'Warm cream, rust and moss with soft rolloff.', { brightness: 0.05, contrast: 0.94, saturation: 1.04, temperature: 0.2, tint: 0.02 }, 'kids', { grain: 6, vignette: 0.18, letterbox: 0 }),
  D('low_poly_world', 'Low-poly world', '3D', 'Low-poly 3d world, flat shaded facets, geometric trees, clean ambient occlusion.', 'photorealistic, detailed texture, anime, text, watermark', 'Cool teal shadows and warm sunlit facets.', { brightness: 0.02, contrast: 1.1, saturation: 1.12, temperature: 0.06, tint: -0.02 }, 'story'),
  D('polished_cgi_feature', 'Polished CGI feature', '3D', 'Polished cgi feature frame, cinematic lighting, detailed materials, seamless depth of field.', 'flat illustration, anime, low poly, text, watermark', 'Rich contrast with controlled highlights.', { brightness: 0.01, contrast: 1.18, saturation: 1.02, temperature: 0.04, tint: -0.02 }, 'story'),
  D('papercraft_diorama', 'Papercraft diorama', '3D', 'Layered papercraft diorama, cut paper edges, folded depth, tabletop lighting.', 'glossy, photorealistic, anime, text, watermark', 'Warm paper whites with colored card accents.', { brightness: 0.05, contrast: 1.02, saturation: 1.06, temperature: 0.12, tint: 0.02 }, 'kids'),

  // Cartoon
  D('thick_line_cartoon', 'Thick-line cartoon', 'Cartoon', 'Thick-line cartoon, bold silhouettes, simple shapes, flat colors, expressive poses.', 'photorealistic, anime, detailed texture, text, watermark', 'Saturated primaries with deep outlines.', { brightness: 0.03, contrast: 1.16, saturation: 1.24, temperature: 0.02, tint: 0.02 }, 'kids'),
  D('retro_rubber_hose', 'Retro rubber-hose', 'Cartoon', 'Retro rubber-hose cartoon, 1930s inspired, bendy limbs, pie-cut eyes, film grain.', 'modern, 3d render, photorealistic, text, watermark', 'Sepia blacks and warm cream whites.', { brightness: -0.02, contrast: 1.2, saturation: 0.82, temperature: 0.26, tint: 0.06 }, 'kids', { grain: 14, vignette: 0.32, letterbox: 0.04 }),
  D('flat_vector_cartoon', 'Flat vector cartoon', 'Cartoon', 'Flat vector cartoon, geometric shapes, clean edges, minimal shading, bright palette.', 'texture, grain, 3d render, text, watermark', 'Bright flat colors with even value.', { brightness: 0.06, contrast: 1.02, saturation: 1.24, temperature: 0.02, tint: 0.02 }, 'kids', { grain: 0, vignette: 0, letterbox: 0 }),
  D('watercolor_cartoon', 'Watercolor cartoon', 'Cartoon', 'Watercolor cartoon, loose ink outlines, paper bleed, cheerful simplified characters.', 'flat vector, 3d render, harsh contrast, text, watermark', 'Soft washes with lifted paper whites.', { brightness: 0.07, contrast: 0.94, saturation: 1.1, temperature: 0.14, tint: 0.08 }, 'kids'),
  D('comic_panel', 'Comic panel', 'Cartoon', 'Comic panel art, halftone shading, bold ink, dramatic panel framing, dynamic action.', 'photorealistic, soft pastel, 3d render, text, watermark', 'Punchy primaries with black ink.', { brightness: 0.0, contrast: 1.26, saturation: 1.18, temperature: 0.04, tint: 0.02 }, 'story'),
  D('saturday_morning_cartoon', 'Saturday morning cartoon', 'Cartoon', 'Saturday morning cartoon, bouncy shapes, friendly faces, bright backgrounds, clean linework.', 'horror, gritty, photorealistic, text, watermark', 'Sunny yellows, sky blues and candy accents.', { brightness: 0.08, contrast: 1.04, saturation: 1.3, temperature: 0.08, tint: 0.04 }, 'kids'),

  // Realistic
  D('natural_documentary', 'Natural documentary', 'Realistic', 'Natural documentary photography, available light, true color, candid framing, fine detail.', 'stylized, illustration, heavy grade, text, watermark', 'Neutral daylight with accurate skin tones.', { brightness: 0.01, contrast: 1.04, saturation: 1.02, temperature: 0.02, tint: 0 }, 'documentary'),
  D('film_noir', 'Film noir', 'Realistic', 'Film noir black and white, hard side light, venetian shadows, smoke, 1940s grain.', 'color, soft light, anime, text, watermark', 'Monochrome with deep crushed blacks.', { brightness: -0.04, contrast: 1.38, saturation: 0, temperature: -0.1, tint: 0 }, 'horror', { grain: 18, vignette: 0.6, letterbox: 0.08 }),
  D('golden_hour_portrait', 'Golden-hour portrait', 'Realistic', 'Golden-hour portrait, warm backlight, soft skin, shallow depth of field, natural lens flare.', 'flat lighting, harsh shadows, illustration, text, watermark', 'Honey highlights with warm shadows.', { brightness: 0.05, contrast: 1.08, saturation: 1.08, temperature: 0.3, tint: 0.06 }, 'story'),
  D('street_photography', 'Street photography', 'Realistic', 'Street photography, candid city moment, overcast light, honest color, slight grain.', 'studio lighting, staged, illustration, text, watermark', 'Cool concrete grays with warm signs.', { brightness: 0, contrast: 1.12, saturation: 0.96, temperature: -0.06, tint: 0.02 }, 'documentary'),
  D('studio_product_light', 'Studio product light', 'Realistic', 'Studio product photography, seamless backdrop, controlled softbox highlights, precise detail.', 'candid, messy, outdoor, text, watermark', 'Clean whites, neutral grays, accurate color.', { brightness: 0.05, contrast: 1.06, saturation: 1.02, temperature: 0.02, tint: 0 }, 'story'),
  D('vintage_35mm', 'Vintage 35mm', 'Realistic', 'Vintage 35mm film look, faded color, visible grain, halation, 1970s color science.', 'digital sharpness, modern grade, illustration, text, watermark', 'Faded warm highlights and muted greens.', { brightness: 0.03, contrast: 1.08, saturation: 0.9, temperature: 0.3, tint: -0.12 }, 'documentary', { grain: 16, vignette: 0.3, letterbox: 0.04 }),

  // Horror
  D('foggy_folk_horror', 'Foggy folk horror', 'Horror', 'Folk horror, dense fog, wet earth, muted ritual colors, unsettling stillness.', 'bright, cheerful, clean studio, text, watermark', 'Desaturated moss, bone and cold fog.', { brightness: -0.06, contrast: 1.2, saturation: 0.76, temperature: -0.12, tint: 0.06 }, 'horror', { grain: 12, vignette: 0.52, letterbox: 0.06 }),
  D('giallo_colour_horror', 'Giallo colour horror', 'Horror', 'Giallo horror, saturated red and blue light, black gloves, theatrical shadows, film grain.', 'pastel, naturalistic, flat lighting, text, watermark', 'Blood red, cobalt and deep black.', { brightness: -0.03, contrast: 1.32, saturation: 1.34, temperature: 0.08, tint: 0.16 }, 'horror', { grain: 15, vignette: 0.5, letterbox: 0.06 }),
  D('cosmic_dread', 'Cosmic dread', 'Horror', 'Cosmic horror, vast scale, impossible geometry, cold starlight, tiny human figures.', 'cheerful, cozy, bright daylight, text, watermark', 'Cold cyan shadows and bruised purple.', { brightness: -0.08, contrast: 1.26, saturation: 0.88, temperature: -0.28, tint: 0.14 }, 'horror', { grain: 10, vignette: 0.58, letterbox: 0.08 }),
  D('found_footage_night', 'Found-footage night', 'Horror', 'Found-footage night video, handheld frame, harsh camera light, sensor noise, VHS artifacts.', 'cinematic, smooth, studio, text, watermark', 'Green-tinted shadow, blown highlights.', { brightness: -0.02, contrast: 1.22, saturation: 0.82, temperature: -0.14, tint: 0.18 }, 'horror', { grain: 28, vignette: 0.66, letterbox: 0 }),
  D('gothic_candlelight', 'Gothic candlelight', 'Horror', 'Gothic candlelight, stone corridors, warm pools of light, deep darkness, old textures.', 'daylight, modern, bright, text, watermark', 'Amber flame against blue-black stone.', { brightness: -0.1, contrast: 1.3, saturation: 0.94, temperature: 0.18, tint: -0.04 }, 'horror', { grain: 12, vignette: 0.62, letterbox: 0.05 }),
  D('wet_organic_texture', 'Wet organic texture', 'Horror', 'Body-horror texture, wet organic surfaces, visceral detail, clinical cold light.', 'clean, cute, cartoon, text, watermark', 'Sickly green and raw red, low saturation.', { brightness: -0.06, contrast: 1.34, saturation: 1.06, temperature: -0.18, tint: 0.22 }, 'horror', { grain: 10, vignette: 0.55, letterbox: 0 }),

  // Art
  D('oil_painting', 'Oil painting', 'Art', 'Oil painting, visible impasto, rich pigments, classical composition, soft varnish glow.', 'digital render, anime, flat vector, text, watermark', 'Deep umber shadows and luminous warm light.', { brightness: 0.02, contrast: 1.16, saturation: 1.08, temperature: 0.18, tint: 0.04 }, 'story'),
  D('watercolor_wash', 'Watercolor wash', 'Art', 'Watercolor wash, wet-on-wet blooms, soft edges, paper grain, airy negative space.', 'digital sharpness, heavy contrast, 3d render, text, watermark', 'Pale washes with bright paper whites.', { brightness: 0.08, contrast: 0.9, saturation: 1.08, temperature: 0.08, tint: 0.08 }, 'story'),
  D('charcoal_sketch', 'Charcoal sketch', 'Art', 'Charcoal sketch, rough expressive strokes, smudged values, textured paper.', 'color, polished render, anime, text, watermark', 'Graphite gray with warm paper tone.', { brightness: 0.02, contrast: 1.28, saturation: 0, temperature: 0.06, tint: 0 }, 'story', { grain: 12, vignette: 0.28, letterbox: 0 }),
  D('woodblock_print', 'Woodblock print', 'Art', 'Woodblock print, flat ink areas, carved line texture, limited natural pigments.', 'photorealistic, 3d render, soft gradient, text, watermark', 'Indigo, vermilion and paper cream.', { brightness: 0.03, contrast: 1.22, saturation: 1.12, temperature: 0.08, tint: 0.06 }, 'story'),
  D('art_deco_poster', 'Art deco poster', 'Art', 'Art deco poster, geometric ornament, streamlined shapes, metallic accents, symmetrical framing.', 'messy, photorealistic, anime, text, watermark', 'Gold, emerald and midnight blue.', { brightness: 0.02, contrast: 1.24, saturation: 1.14, temperature: 0.12, tint: 0.02 }, 'story'),
  D('surreal_collage', 'Surreal collage', 'Art', 'Surreal collage, cut-paper fragments, dreamlike scale, unexpected juxtaposition, vintage print texture.', 'coherent realism, anime, clean render, text, watermark', 'Muted print colors with selective vivid accents.', { brightness: 0.02, contrast: 1.18, saturation: 1.06, temperature: 0.06, tint: 0.08 }, 'story'),

  // Legacy IDs kept so existing projects keep rendering.
  D('cinematic', 'Cinematic film still', 'Realistic', 'Cinematic film still, anamorphic framing, soft key light, teal and amber grade, shallow depth of field.', 'illustration, flat vector, text, watermark', 'Teal shadows with warm amber highlights.', { brightness: 0.02, contrast: 1.14, saturation: 0.96, temperature: 0.18, tint: -0.04 }, 'story', { grain: 8, vignette: 0.35, letterbox: 0.06 }),
  D('storybook', 'Warm storybook', 'Cartoon', 'Warm children storybook illustration, soft gouache textures, rounded shapes, gentle pastel palette, no harsh shadows.', 'photorealistic, horror, harsh contrast, text, watermark', 'Honeyed pastels with soft edges.', { brightness: 0.06, contrast: 0.98, saturation: 1.18, temperature: 0.24, tint: 0.05 }, 'kids', { grain: 0, vignette: 0.12, letterbox: 0 }),
  D('noir', 'Film noir', 'Realistic', 'High contrast black and white noir, hard side lighting, deep shadows, smoke in the air, 1940s film grain.', 'color, soft light, anime, text, watermark', 'Monochrome with crushed blacks.', { brightness: -0.04, contrast: 1.38, saturation: 0, temperature: -0.1, tint: 0 }, 'horror', { grain: 18, vignette: 0.6, letterbox: 0.08 }),
  D('pastel', 'Soft pastel photo', 'Realistic', 'Soft pastel photography, airy light, low contrast, pale peach and mint palette, clean minimal composition.', 'neon, horror, heavy grain, text, watermark', 'Pale peach and mint with lifted shadows.', { brightness: 0.1, contrast: 0.9, saturation: 1.06, temperature: 0.1, tint: 0.12 }, 'story'),
  D('documentary', 'Natural documentary', 'Realistic', 'Natural documentary photography, available light, true-to-life colour, reportage framing, no stylisation.', 'stylized, illustration, heavy grade, text, watermark', 'Neutral daylight with accurate skin.', { brightness: 0.01, contrast: 1.04, saturation: 1.02, temperature: 0.02, tint: 0 }, 'documentary'),
  D('retro', 'Vintage colour film', 'Realistic', 'Vintage 35mm film look, warm faded colours, visible grain, slight halation, 1970s colour science.', 'digital sharpness, modern grade, illustration, text, watermark', 'Faded warm highlights and muted greens.', { brightness: 0.03, contrast: 1.08, saturation: 0.9, temperature: 0.3, tint: -0.12 }, 'story', { grain: 24, vignette: 0.3, letterbox: 0.04 }),
];

function definitionToPreset(def: Definition): StylePreset {
  return {
    id: def.id,
    name: def.name,
    group: def.group,
    promptSuffix: def.suffix,
    negativePrompt: def.negative,
    colourGradeHint: def.gradeHint,
    grade: def.grade,
    videoType: def.videoType ?? 'story',
    effects: { ...DEFAULT_EFFECTS, ...(def.effects ?? {}) },
    captions:
      def.id === 'retro'
        ? { ...DEFAULT_CAPTIONS, style: 'bold-pop' }
        : { ...DEFAULT_CAPTIONS },
    samplePrompts: [...SAMPLE_SUBJECTS],
    previewImage: null,
  };
}

export const STYLE_PRESETS: readonly StylePreset[] = DEFINITIONS.map(definitionToPreset);

export const STYLE_GROUPS: readonly StyleGroup[] = [
  'Anime',
  '3D',
  'Cartoon',
  'Realistic',
  'Horror',
  'Art',
  'My styles',
];

export function getStylePreset(id: string | null | undefined): StylePreset | null {
  return STYLE_PRESETS.find((preset) => preset.id === id) ?? null;
}

export interface PresetPromptOptions {
  aspect?: '16:9' | '9:16' | '1:1';
  extra?: string | null;
}

export function stylePrompt(core: string, preset: StylePreset, options: PresetPromptOptions = {}): string {
  const style = preset.promptSuffix.trim();
  let subject = core.trim() || 'a quiet establishing shot';
  if (style && subject.toLowerCase().startsWith(style.toLowerCase())) {
    subject = subject.slice(style.length).trim().replace(/^[,.]\s*/, '');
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
    .replace(/\.\.+/g, '.')
    .replace(/\s{2,}/g, ' ');
}

export function effectsForPreset(preset: StylePreset): LookEffects {
  return { ...DEFAULT_EFFECTS, ...preset.effects };
}

export function captionsForPreset(preset: StylePreset): CaptionLook {
  return { ...DEFAULT_CAPTIONS, ...preset.captions };
}

export function presetLook(preset: StylePreset): {
  grade: GradeKnobs;
  effects: LookEffects;
  captions: CaptionLook;
  videoType: LookVideoType;
} {
  return {
    grade: { ...preset.grade },
    effects: effectsForPreset(preset),
    captions: captionsForPreset(preset),
    videoType: preset.videoType,
  };
}

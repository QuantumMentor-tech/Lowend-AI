import { describe, expect, it } from 'vitest';
import {
  CAPTION_STYLE_IDS,
  DEFAULT_CAPTIONS,
  DEFAULT_GRADE,
  DEFAULT_WATERMARK,
  MAX_REFERENCE_IMAGES,
  WATERMARK_POSITIONS,
  type LookSettings,
} from '../../src/shared/look';
import { STYLE_GROUPS, STYLE_PRESETS, getStylePreset, presetLook, stylePrompt } from '../../src/core/look/presets';
import { SAMPLES_PER_PRESET, checkAllPresets, checkPreset, shippedPresets } from '../../src/core/look/gate';
import {
  AUTO_GRADES,
  averageSwatch,
  clampGrade,
  gradeFilter,
  gradeFromSwatch,
  resolveGrade,
  swatchTemperature,
  swatchTint,
} from '../../src/core/look/grade';
import {
  clampEffects,
  clampWatermark,
  effectsFilter,
  escapeDrawText,
  fillMargin,
  logoOverlayFilters,
  toFfmpegColor,
  watermarkLayout,
  watermarkMarginPx,
} from '../../src/core/look/effects';
import {
  assColor,
  assTime,
  buildAss,
  captionCues,
  captionFontPx,
  captionMarginPx,
  captionsActive,
} from '../../src/core/look/captions';
import { normalizeCaptions, normalizeGrade, normalizeLook, normalizeMyStyle } from '../../src/core/look/schema';
import { MyStyleStore } from '../../src/core/look/store';
import { resolveLook, stylePromptSuffix } from '../../src/core/look/service';
import {
  FONT_CANDIDATES,
  candidatesFor,
  captionFontFamily,
  fontDirs,
  resolveFont,
  watermarkFontFamily,
} from '../../src/core/look/fonts';
import { stageFonts } from '../../src/core/render/fonts';
import { migrate } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import { openDatabase } from '../../src/core/db/sqlite';
import { compileTimeline } from '../../src/core/render/compiler';
import { pickEncoder } from '../../src/core/render/encoders';
import type { CaptionWord, Timeline, TimelineLook } from '../../src/shared/timeline';

const X264 = pickEncoder([]);

function makeDb() {
  const db = openDatabase(':memory:');
  migrate(db, MIGRATIONS);
  return db;
}

const WORDS: CaptionWord[] = [
  { text: 'the', start: 0, end: 0.25 },
  { text: 'night', start: 0.25, end: 0.6 },
  { text: 'was', start: 0.6, end: 0.8 },
  { text: 'quiet', start: 0.8, end: 1.3 },
  { text: 'and', start: 1.35, end: 1.5 },
  { text: 'cold', start: 1.5, end: 1.9 },
];

function lookSettings(overrides: Partial<LookSettings> = {}): LookSettings {
  return {
    version: 1,
    preset: 'cinematic',
    grade: { ...DEFAULT_GRADE },
    effects: { grain: 0, vignette: 0, letterbox: 0 },
    captions: { ...DEFAULT_CAPTIONS },
    watermark: { ...DEFAULT_WATERMARK },
    ...overrides,
  };
}

function timelineLook(overrides: Partial<TimelineLook> = {}): TimelineLook {
  return {
    grade: { brightness: 0.02, contrast: 1.14, saturation: 0.96, temperature: 0.18, tint: -0.04 },
    effects: { grain: 8, vignette: 0.3, letterbox: 0 },
    captions: { ...DEFAULT_CAPTIONS },
    watermark: null,
    logoPath: null,
    captionFontFile: null,
    watermarkFontFile: null,
    ...overrides,
  };
}

function makeTimeline(look: TimelineLook | undefined, overrides: Partial<Timeline> = {}): Timeline {
  return {
    version: 1,
    projectId: 'p1',
    width: 1920,
    height: 1080,
    fps: 30,
    aspect: '16:9',
    durationSec: 2,
    crossfadeSec: 0,
    output: {
      mp4Path: 'C:/out/p1/video.mp4',
      srtPath: 'C:/out/p1/captions.srt',
      assPath: 'C:/out/p1/captions.ass',
      burnCaptions: true,
    },
    ...(look ? { look } : {}),
    tracks: {
      pictures: [
        {
          sceneIdx: 0,
          path: 'C:/p/a.jpg',
          media: 'still',
          startSec: 0,
          durationSec: 2,
          camera: 'none',
          transitionSec: 0,
        },
      ],
      voice: [],
      music: [],
      sfx: [],
      captions: WORDS,
    },
    ...overrides,
  };
}

describe('style presets and the ten-sample gate', () => {
  it('ships 30+ original presets in seven groups', () => {
    expect(STYLE_PRESETS.length).toBeGreaterThanOrEqual(30);
    expect(new Set(STYLE_PRESETS.map((preset) => preset.id)).size).toBe(STYLE_PRESETS.length);
    expect(new Set(STYLE_PRESETS.map((preset) => preset.group))).toEqual(
      new Set(['Anime', '3D', 'Cartoon', 'Realistic', 'Horror', 'Art']),
    );
    expect(STYLE_GROUPS).toEqual(['Anime', '3D', 'Cartoon', 'Realistic', 'Horror', 'Art', 'My styles']);
    for (const preset of STYLE_PRESETS) {
      expect(preset.name).not.toMatch(/ghibli|pixar|disney|marvel|nolan|miyazaki|simpsons|lego|barbie/i);
      expect(preset.negativePrompt.length).toBeGreaterThan(10);
      expect(preset.colourGradeHint.length).toBeGreaterThan(5);
    }
  });

  it('gives every preset exactly ten distinct sample prompts', () => {
    for (const preset of STYLE_PRESETS) {
      expect(preset.samplePrompts, preset.id).toHaveLength(SAMPLES_PER_PRESET);
      expect(new Set(preset.samplePrompts).size, preset.id).toBe(SAMPLES_PER_PRESET);
    }
  });

  it('passes the gate for every preset', () => {
    const checks = checkAllPresets();
    expect(checks).toHaveLength(STYLE_PRESETS.length);
    for (const check of checks) {
      expect(check.problems, check.id).toEqual([]);
      expect(check.ok, check.id).toBe(true);
      expect(check.passed).toBe(SAMPLES_PER_PRESET);
    }
    expect(shippedPresets()).toHaveLength(STYLE_PRESETS.length);
  });

  it('rejects a preset that is missing a sample', () => {
    const broken = { ...STYLE_PRESETS[0], samplePrompts: STYLE_PRESETS[0].samplePrompts.slice(0, 9) };
    const check = checkPreset(broken);
    expect(check.ok).toBe(false);
    expect(check.problems.join(' ')).toContain('expected 10 sample prompts');
  });

  it('rejects a preset with duplicated samples', () => {
    const samples = [...STYLE_PRESETS[0].samplePrompts];
    samples[1] = samples[0];
    const check = checkPreset({ ...STYLE_PRESETS[0], samplePrompts: samples });
    expect(check.ok).toBe(false);
    expect(check.problems.join(' ')).toContain('duplicates');
  });

  it('filters a failing preset out of the shipped list', () => {
    const broken = { ...STYLE_PRESETS[0], samplePrompts: [] };
    expect(shippedPresets([broken, ...STYLE_PRESETS.slice(1)])).toHaveLength(STYLE_PRESETS.length - 1);
  });

  it('builds a deterministic, idempotent style prompt', () => {
    const preset = STYLE_PRESETS[0];
    const once = stylePrompt('a lone figure', preset);
    const twice = stylePrompt(once, preset);
    expect(once).toContain('a lone figure');
    expect(twice.split(preset.promptSuffix).length - 1).toBe(1);
  });

  it('frames the prompt for the chosen aspect', () => {
    const preset = STYLE_PRESETS[0];
    expect(stylePrompt('a cat', preset, { aspect: '9:16' })).toContain('9:16');
    expect(stylePrompt('a cat', preset, { aspect: '16:9' })).toContain('16:9');
  });

  it('fills effects and caption defaults per preset', () => {
    const look = presetLook(getStylePreset('vintage_35mm')!);
    expect(look.effects.grain).toBeGreaterThan(0);
    expect(look.captions.style).toBeTruthy();
  });

  it('returns null for an unknown preset id', () => {
    expect(getStylePreset('nope')).toBeNull();
  });
});

describe('colour grade', () => {
  it('has an automatic grade for every video type', () => {
    expect(Object.keys(AUTO_GRADES).sort()).toEqual(['documentary', 'horror', 'kids', 'sleep', 'story', 'vertical']);
  });

  it('clamps knobs into their allowed ranges', () => {
    const clamped = clampGrade({ brightness: 5, contrast: 0, saturation: 9, temperature: -9, tint: 9 });
    expect(clamped).toEqual({ brightness: 0.3, contrast: 0.5, saturation: 2, temperature: -1, tint: 1 });
  });

  it('resolves each mode', () => {
    expect(resolveGrade(null).neutral).toBe(true);
    expect(resolveGrade({ ...DEFAULT_GRADE, mode: 'off' }).neutral).toBe(true);
    expect(resolveGrade({ ...DEFAULT_GRADE, mode: 'auto', videoType: 'horror' }).knobs).toEqual(AUTO_GRADES.horror);
    expect(resolveGrade({ ...DEFAULT_GRADE, mode: 'custom' }).reason).toBe('Custom grade.');
    const reference = resolveGrade({
      ...DEFAULT_GRADE,
      mode: 'reference',
      referenceSwatch: { r: 200, g: 120, b: 90 },
    });
    expect(reference.reason).toContain('reference frame');
  });

  it('falls back to the automatic grade when no reference was measured', () => {
    const resolved = resolveGrade({ ...DEFAULT_GRADE, mode: 'reference', videoType: 'kids', referenceSwatch: null });
    expect(resolved.knobs).toEqual(AUTO_GRADES.kids);
    expect(resolved.reason).toContain('No reference frame');
  });

  it('reads warmth and tint from a swatch', () => {
    expect(swatchTemperature({ r: 220, g: 150, b: 100 })).toBeGreaterThan(0);
    expect(swatchTemperature({ r: 100, g: 150, b: 220 })).toBeLessThan(0);
    expect(swatchTint({ r: 200, g: 100, b: 200 })).toBeGreaterThan(0);
    expect(swatchTint({ r: 100, g: 200, b: 100 })).toBeLessThan(0);
  });

  it('never over-applies a reference', () => {
    const knobs = gradeFromSwatch({ r: 255, g: 255, b: 255 });
    expect(knobs.brightness).toBeLessThanOrEqual(0.12);
    expect(knobs.contrast).toBeLessThanOrEqual(1.2);
  });

  it('averages a pixel buffer in both channel orders', () => {
    const rgb = averageSwatch([10, 20, 30, 30, 40, 50], 3);
    expect(rgb).toEqual({ r: 20, g: 30, b: 40 });
    // BGRA, as Electron's bitmap delivers it.
    const bgra = averageSwatch([30, 20, 10, 255, 50, 40, 30, 255], 4, { swapRedBlue: true });
    expect(bgra).toEqual({ r: 20, g: 30, b: 40 });
  });

  it('returns null for an empty buffer', () => {
    expect(averageSwatch([], 3)).toBeNull();
  });

  it('emits an eq filter and skips it when neutral', () => {
    expect(gradeFilter({ brightness: 0, contrast: 1, saturation: 1, temperature: 0, tint: 0 })).toBe('');
    const filter = gradeFilter({ brightness: 0.05, contrast: 1.1, saturation: 1.2, temperature: 0.4, tint: -0.3 });
    expect(filter).toContain('eq=brightness=0.05');
    expect(filter).toContain('colorbalance=');
    expect(filter.split('colorbalance=').length - 1).toBe(2);
  });
});

describe('film effects and watermark', () => {
  it('clamps effects', () => {
    expect(clampEffects({ grain: 999, vignette: -1, letterbox: 5 })).toEqual({
      grain: 40,
      vignette: 0,
      letterbox: 0.2,
    });
    expect(clampEffects(null)).toEqual({ grain: 0, vignette: 0, letterbox: 0 });
  });

  it('emits an empty chain when everything is off', () => {
    expect(effectsFilter({ grain: 0, vignette: 0, letterbox: 0 }, { width: 1920, height: 1080 })).toBe('');
  });

  it('orders letterbox, vignette and grain', () => {
    const filter = effectsFilter({ grain: 20, vignette: 0.5, letterbox: 0.1 }, { width: 1920, height: 1080 });
    const scale = filter.indexOf('scale=');
    const vignette = filter.indexOf('vignette=');
    const noise = filter.indexOf('noise=');
    expect(scale).toBeGreaterThanOrEqual(0);
    expect(vignette).toBeGreaterThan(scale);
    expect(noise).toBeGreaterThan(vignette);
  });

  it('uses a fixed grain seed so renders are reproducible', () => {
    const filter = effectsFilter({ grain: 10, vignette: 0, letterbox: 0 }, { width: 1920, height: 1080 });
    expect(filter).toContain('all_seed=7');
    expect(filter).toBe(effectsFilter({ grain: 10, vignette: 0, letterbox: 0 }, { width: 1920, height: 1080 }));
  });

  it('keeps letterbox dimensions even for H.264', () => {
    const filter = effectsFilter({ grain: 0, vignette: 0, letterbox: 0.07 }, { width: 1920, height: 1080 });
    const match = /scale=1920:(\d+)/.exec(filter);
    expect(match).not.toBeNull();
    expect(Number(match![1]) % 2).toBe(0);
  });

  it('lays the watermark out on a 3x3 grid', () => {
    expect(watermarkLayout('top-left')).toEqual({ x: '@M@', y: '@M@' });
    expect(watermarkLayout('bottom-right')).toEqual({ x: 'W-w-@M@', y: 'H-h-@M@' });
    expect(watermarkLayout('center')).toEqual({ x: '(W-w)/2', y: '(H-h)/2' });
    for (const position of WATERMARK_POSITIONS) {
      expect(fillMargin(watermarkLayout(position).x, 40)).not.toContain('@M@');
      expect(fillMargin(watermarkLayout(position).y, 40)).not.toContain('@M@');
    }
  });

  it('scales the margin with the frame width', () => {
    expect(watermarkMarginPx(4, 1920)).toBe(77);
    expect(watermarkMarginPx(0, 1920)).toBe(0);
    expect(watermarkMarginPx(50, 1920)).toBe(384);
  });

  it('drops a watermark that has nothing to draw', () => {
    expect(clampWatermark(null)).toBeNull();
    expect(clampWatermark({ ...DEFAULT_WATERMARK, enabled: false })).toBeNull();
    expect(clampWatermark({ ...DEFAULT_WATERMARK, enabled: true, text: '   ' })).toBeNull();
    expect(clampWatermark({ ...DEFAULT_WATERMARK, enabled: true, kind: 'logo', logoPath: null })).toBeNull();
    const kept = clampWatermark({ ...DEFAULT_WATERMARK, enabled: true, text: 'Hi', sizePct: 99 });
    expect(kept?.sizePct).toBe(25);
  });

  it('builds a two-node logo overlay chain', () => {
    const nodes = logoOverlayFilters({
      baseLabel: 'look',
      inputIndex: 3,
      width: 1920,
      look: { ...DEFAULT_WATERMARK, enabled: true, kind: 'logo', logoPath: 'C:/l.png', opacity: 0.5, sizePct: 10 },
      outLabel: 'wmlogo',
    });
    expect(nodes).toHaveLength(2);
    expect(nodes[0]).toContain('[3:v]scale=192:');
    expect(nodes[0]).toContain('colorchannelmixer=aa=0.50');
    expect(nodes[1]).toContain('[look][wmlogo]overlay=');
    expect(nodes[1]).toContain('[wmlogo]');
  });

  it('converts colours and escapes drawtext text', () => {
    expect(toFfmpegColor('#FF0000', 1)).toBe('0xff0000');
    expect(toFfmpegColor('#00ff00', 0.5)).toBe('0x00ff00@0.50');
    expect(toFfmpegColor('nonsense')).toBe('0xffffff');
    expect(escapeDrawText("50% it's: here")).toBe("50\\% it\\\\\\'s\\: here");
  });
});

describe('caption styles', () => {
  it('offers at least eight styles', () => {
    expect(CAPTION_STYLE_IDS.length).toBeGreaterThanOrEqual(8);
  });

  it('groups words into short cues', () => {
    const cues = captionCues(WORDS, 2);
    expect(cues.length).toBeGreaterThan(1);
    for (const cue of cues) expect(cue.words.length).toBeLessThanOrEqual(2);
    expect(cues[0].text).toBe('the night');
  });

  it('breaks a cue on a long pause', () => {
    const cues = captionCues(
      [
        { text: 'one', start: 0, end: 0.3 },
        { text: 'two', start: 2.5, end: 2.9 },
      ],
      6,
    );
    expect(cues).toHaveLength(2);
  });

  it('formats ASS timestamps and colours', () => {
    expect(assTime(0)).toBe('0:00:00.00');
    expect(assTime(3661.25)).toBe('1:01:01.25');
    expect(assColor('#ff0000').toLowerCase()).toBe('&h000000ff');
    // Half opacity is alpha 128 (0x80) in ASS's inverted alpha channel.
    expect(assColor('#ffffff', 0.5).toLowerCase()).toBe('&h80ffffff');
    expect(assColor('#ffffff', 1).toLowerCase()).toBe('&h00ffffff');
  });

  it('scales the font size with the frame', () => {
    const look = { ...DEFAULT_CAPTIONS, sizePct: 5 };
    expect(captionFontPx(look, 1080)).toBe(54);
    expect(captionFontPx(look, 1920)).toBe(96);
    expect(captionMarginPx({ ...look, position: 'middle' }, 1080)).toBe(0);
    expect(captionMarginPx({ ...look, position: 'bottom' }, 1080)).toBe(43);
  });

  it('writes a valid ASS file for every style', () => {
    const cues = captionCues(WORDS, 3);
    for (const style of CAPTION_STYLE_IDS) {
      const ass = buildAss(cues, { ...DEFAULT_CAPTIONS, style }, { width: 1920, height: 1080 });
      expect(ass.startsWith('[Script Info]'), style).toBe(true);
      expect(ass).toContain('Style: Caption');
      expect(ass).toContain('[Events]');
      expect(ass.split('Dialogue: 0,').length - 1, style).toBe(cues.length);
      // Every bracket tag must be closed; a broken tag makes libass drop the line.
      expect(ass.includes('{'), style).toBe(ass.includes('}'));
    }
  });

  it('uses karaoke timing only for the karaoke style', () => {
    const cues = captionCues(WORDS, 3);
    const karaoke = buildAss(cues, { ...DEFAULT_CAPTIONS, style: 'karaoke' }, { width: 1920, height: 1080 });
    const minimal = buildAss(cues, { ...DEFAULT_CAPTIONS, style: 'minimal' }, { width: 1920, height: 1080 });
    expect(karaoke).toContain('\\k');
    expect(minimal).not.toContain('\\k');
  });

  it('puts the highlight colour on the primary slot for karaoke', () => {
    const cues = captionCues(WORDS, 3);
    const ass = buildAss(
      cues,
      { ...DEFAULT_CAPTIONS, style: 'karaoke', highlightColor: '#ff0000' },
      { width: 1920, height: 1080 },
    );
    const styleLine = ass.split('\n').find((line) => line.startsWith('Style: Caption'))!;
    expect(styleLine.toLowerCase()).toContain('&h000000ff');
  });

  it('uses box borders for pill and boxed styles', () => {
    const cues = captionCues(WORDS, 3);
    for (const style of ['pill', 'boxed'] as const) {
      const ass = buildAss(cues, { ...DEFAULT_CAPTIONS, style }, { width: 1920, height: 1080 });
      const fields = ass
        .split('\n')
        .find((line) => line.startsWith('Style: Caption'))!
        .split(',');
      // BorderStyle is field 15 (0-based) in the Format line above.
      expect(fields[15], style).toBe('3');
    }
  });

  it('uppercases text when asked', () => {
    const cues = captionCues(WORDS, 3);
    const ass = buildAss(cues, { ...DEFAULT_CAPTIONS, uppercase: true }, { width: 1920, height: 1080 });
    expect(ass).toContain('THE NIGHT');
    expect(ass).not.toContain('the night');
  });

  it('trims cues that start past a preview limit', () => {
    const cues = captionCues(WORDS, 2);
    const ass = buildAss(cues, DEFAULT_CAPTIONS, { width: 1920, height: 1080, durationSec: 1 });
    expect(ass).toContain('Dialogue: 0,0:00:00.00');
    expect(ass).not.toContain('0:00:01.50');
  });

  it('knows when captions are produced at all', () => {
    expect(captionsActive(DEFAULT_CAPTIONS, WORDS)).toBe(true);
    expect(captionsActive({ ...DEFAULT_CAPTIONS, enabled: false }, WORDS)).toBe(false);
    expect(captionsActive(DEFAULT_CAPTIONS, [])).toBe(false);
  });
});

describe('settings normalisation', () => {
  it('fills defaults from nothing', () => {
    const look = normalizeLook(null);
    expect(look.version).toBe(1);
    expect(look.grade.mode).toBe('auto');
    expect(look.captions.style).toBe('pill');
  });

  it('rejects out-of-range and unknown values', () => {
    const look = normalizeLook({
      preset: 'nope',
      grade: { mode: 'nope', videoType: 'nope', brightness: 9 },
      effects: { grain: -5, letterbox: 9 },
      captions: { style: 'nope', sizePct: 99, color: 'red' },
      watermark: { kind: 'nope', sizePct: 999, color: '#GGGGGG' },
    });
    expect(look.preset).toBe('cinematic');
    expect(look.grade.mode).toBe('auto');
    expect(look.grade.videoType).toBe('story');
    expect(look.grade.brightness).toBe(0.3);
    expect(look.effects.grain).toBe(0);
    expect(look.effects.letterbox).toBe(0.2);
    expect(look.captions.style).toBe('pill');
    expect(look.captions.sizePct).toBe(12);
    expect(look.captions.color).toBe('#ffffff');
    expect(look.watermark.kind).toBe('text');
    expect(look.watermark.sizePct).toBe(25);
  });

  it('accepts the custom preset', () => {
    expect(normalizeLook({ preset: 'custom' }).preset).toBe('custom');
  });

  it('keeps a valid swatch and drops an invalid one', () => {
    expect(normalizeGrade({ referenceSwatch: { r: 10, g: 20, b: 30 } }).referenceSwatch).toEqual({
      r: 10,
      g: 20,
      b: 30,
    });
    expect(normalizeGrade({ referenceSwatch: { r: 10 } }).referenceSwatch).toBeNull();
  });

  it('caps reference images on a saved style', () => {
    const style = normalizeMyStyle({
      id: 's1',
      name: 'Mine',
      referenceImages: Array.from({ length: 12 }, (_, i) => 'ref-' + i + '.png'),
    });
    expect(style?.referenceImages).toHaveLength(MAX_REFERENCE_IMAGES);
  });

  it('rejects a style without an id or name', () => {
    expect(normalizeMyStyle({ name: 'x' })).toBeNull();
    expect(normalizeMyStyle({ id: 's1' })).toBeNull();
    expect(normalizeMyStyle(null)).toBeNull();
  });

  it('truncates an over-long caption field', () => {
    expect(normalizeCaptions({ maxWords: 99 }).maxWords).toBe(8);
  });
});

describe('My styles store', () => {
  it('saves, lists, updates and removes a style', () => {
    const store = new MyStyleStore(makeDb());
    const saved = store.save({
      name: 'Warm film',
      description: 'Soft warm film',
      promptSuffix: 'warm film stock',
      referenceImages: ['C:/r1.png', 'C:/r2.png'],
      grade: { ...DEFAULT_GRADE, mode: 'custom', brightness: 0.1 },
      effects: { grain: 12, vignette: 0.2, letterbox: 0 },
      captions: { ...DEFAULT_CAPTIONS, style: 'cinematic' },
      watermark: { ...DEFAULT_WATERMARK },
    });

    expect(saved.id).toBeTruthy();
    expect(store.list()).toHaveLength(1);
    expect(store.get(saved.id)?.grade.brightness).toBe(0.1);
    expect(store.get(saved.id)?.referenceImages).toHaveLength(2);

    const updated = store.save({ ...saved, id: saved.id, name: 'Renamed' });
    expect(updated.id).toBe(saved.id);
    expect(updated.createdAt).toBe(saved.createdAt);
    expect(store.list()).toHaveLength(1);
    expect(store.get(saved.id)?.name).toBe('Renamed');

    store.remove(saved.id);
    expect(store.list()).toHaveLength(0);
    expect(store.get(saved.id)).toBeNull();
  });

  it('names an unnamed style rather than storing an empty one', () => {
    const store = new MyStyleStore(makeDb());
    expect(
      store.save({
        name: '  ',
        grade: DEFAULT_GRADE,
        effects: { grain: 0, vignette: 0, letterbox: 0 },
        captions: DEFAULT_CAPTIONS,
        watermark: DEFAULT_WATERMARK,
      }).name,
    ).toBe('Untitled style');
  });

  it('caps reference images at the limit', () => {
    const store = new MyStyleStore(makeDb());
    const saved = store.save({
      name: 'Many',
      referenceImages: Array.from({ length: 10 }, (_, i) => 'r' + i + '.png'),
      grade: DEFAULT_GRADE,
      effects: { grain: 0, vignette: 0, letterbox: 0 },
      captions: DEFAULT_CAPTIONS,
      watermark: DEFAULT_WATERMARK,
    });
    expect(saved.referenceImages).toHaveLength(MAX_REFERENCE_IMAGES);
  });

  it('survives a corrupt stored row', () => {
    const db = makeDb();
    const store = new MyStyleStore(db);
    const saved = store.save({
      name: 'Broken',
      grade: DEFAULT_GRADE,
      effects: { grain: 0, vignette: 0, letterbox: 0 },
      captions: DEFAULT_CAPTIONS,
      watermark: DEFAULT_WATERMARK,
    });
    db.prepare('UPDATE my_styles SET grade = ?, reference_images = ? WHERE id = ?').run('{not json', 'nope', saved.id);
    const loaded = store.get(saved.id);
    expect(loaded?.grade.mode).toBe(DEFAULT_GRADE.mode);
    expect(loaded?.referenceImages).toEqual([]);
  });
});

describe('look resolution', () => {
  it('resolves settings into the timeline shape', () => {
    const resolved = resolveLook(lookSettings({ grade: { ...DEFAULT_GRADE, mode: 'auto', videoType: 'kids' } }));
    expect(resolved.look.grade).toEqual(AUTO_GRADES.kids);
    expect(resolved.gradeReason).toContain('kids');
    expect(resolved.look.watermark).toBeNull();
  });

  it('warns when a watermark logo is missing', () => {
    const resolved = resolveLook(
      lookSettings({
        watermark: { ...DEFAULT_WATERMARK, enabled: true, kind: 'logo', logoPath: 'C:/missing.png' },
      }),
      { deps: { exists: () => false } },
    );
    expect(resolved.warnings.join(' ')).toContain('missing on disk');
    expect(resolved.look.logoPath).toBeNull();
  });

  it('uses the logo path when the file exists', () => {
    const resolved = resolveLook(
      lookSettings({ watermark: { ...DEFAULT_WATERMARK, enabled: true, kind: 'logo', logoPath: 'C:/logo.png' } }),
      { deps: { exists: () => true } },
    );
    expect(resolved.look.logoPath).toBe('C:/logo.png');
  });

  it('warns when no font file is available', () => {
    const resolved = resolveLook(lookSettings(), { deps: { fontFile: () => null } });
    expect(resolved.warnings.join(' ')).toContain('No font file');
    expect(resolved.look.captionFontFile).toBeNull();
  });

  it('lets a saved style override the knobs and prompts', () => {
    const style = {
      id: 's1',
      name: 'Noir-ish',
      description: 'Hard shadows',
      promptSuffix: 'noir lighting',
      referenceImages: ['C:/r1.png', 'C:/gone.png'],
      grade: { ...DEFAULT_GRADE, mode: 'custom' as const, brightness: -0.2 },
      effects: { grain: 30, vignette: 0.8, letterbox: 0.1 },
      captions: { ...DEFAULT_CAPTIONS, style: 'outline' as const },
      watermark: { ...DEFAULT_WATERMARK },
      createdAt: 1,
    };
    const resolved = resolveLook(lookSettings(), { myStyle: style, deps: { exists: (file) => file.includes('r1') } });
    expect(resolved.look.grade.brightness).toBe(-0.2);
    expect(resolved.look.effects.grain).toBe(30);
    expect(resolved.look.captions.style).toBe('outline');
    expect(resolved.referenceImages).toEqual(['C:/r1.png']);
    expect(stylePromptSuffix(style)).toBe('noir lighting Hard shadows');
  });

  it('caps reference images sent to a provider', () => {
    const style = {
      id: 's1',
      name: 'Many',
      description: '',
      promptSuffix: '',
      referenceImages: Array.from({ length: 12 }, (_, i) => 'r' + i + '.png'),
      grade: DEFAULT_GRADE,
      effects: { grain: 0, vignette: 0, letterbox: 0 },
      captions: DEFAULT_CAPTIONS,
      watermark: DEFAULT_WATERMARK,
      createdAt: 1,
    };
    expect(resolveLook(lookSettings(), { myStyle: style }).referenceImages).toHaveLength(MAX_REFERENCE_IMAGES);
  });
});

describe('font lookup', () => {
  it('offers a fallback file list per family', () => {
    expect(candidatesFor('Georgia')).toContain('georgia.ttf');
    expect(candidatesFor('Unknown')).toContain('DejaVuSans.ttf');
  });

  it('lists platform font folders', () => {
    expect(fontDirs('win32', { WINDIR: 'C:\\Windows' })[0]).toContain('Fonts');
    expect(fontDirs('linux', { HOME: '/home/u' }).length).toBeGreaterThan(0);
  });

  it('finds a family by file name', async () => {
    const resolved = await resolveFont('Georgia', {
      platform: 'win32',
      env: { WINDIR: 'C:\\Windows' },
      list: async (dir) => (dir.includes('Fonts') ? ['georgia.ttf', 'arial.ttf'] : []),
      exists: async () => true,
    });
    expect(resolved.file).toBe('C:\\Windows\\Fonts\\georgia.ttf');
  });

  it('returns null when nothing matches', async () => {
    const resolved = await resolveFont('Georgia', {
      platform: 'win32',
      env: { WINDIR: 'C:\\Windows' },
      list: async () => [],
      exists: async () => false,
    });
    expect(resolved.file).toBeNull();
    expect(resolved.dir).toBeNull();
  });

  it('survives a folder that cannot be read', async () => {
    const resolved = await resolveFont('Arial', {
      platform: 'linux',
      env: {},
      list: async () => {
        throw new Error('denied');
      },
      exists: async () => true,
    });
    expect(resolved.file).toBeNull();
  });

  it('names the family a caption or watermark will use', () => {
    expect(captionFontFamily({ ...DEFAULT_CAPTIONS, font: 'Verdana' })).toBe('Verdana');
    expect(captionFontFamily(null)).toBe('Arial');
    expect(watermarkFontFamily({ ...DEFAULT_WATERMARK, font: 'Impact' })).toBe('Impact');
    expect(FONT_CANDIDATES.some((entry) => entry.family === 'Arial')).toBe(true);
  });
});

describe('font staging', () => {
  it('copies the fonts next to the output and rewrites the paths', async () => {
    const written: { file: string; data: Uint8Array }[] = [];
    const made: string[] = [];
    const result = await stageFonts(
      {
        mkdirp: async (dir) => {
          made.push(dir);
        },
        readFile: async () => new Uint8Array([1, 2, 3]),
        writeFile: async (file, data) => {
          written.push({ file, data });
        },
      },
      makeTimeline(
        timelineLook({
          captionFontFile: 'C:/Windows/Fonts/arial.ttf',
          watermarkFontFile: 'C:/Windows/Fonts/impact.ttf',
          watermark: { ...DEFAULT_WATERMARK, enabled: true, text: 'Hi' },
        }),
      ),
    );

    expect(made).toContain('C:/out/p1/fonts');
    expect(written.map((entry) => entry.file)).toEqual(['C:/out/p1/fonts/arial.ttf', 'C:/out/p1/fonts/impact.ttf']);
    expect(result.timeline.look?.captionFontFile).toBe('fonts/arial.ttf');
    expect(result.timeline.look?.watermarkFontFile).toBe('fonts/impact.ttf');
    expect(result.copied).toHaveLength(2);
    expect(result.warnings).toEqual([]);
  });

  it('drops a font that is missing instead of failing the render', async () => {
    const result = await stageFonts(
      {
        mkdirp: async () => undefined,
        readFile: async () => new Uint8Array(),
        writeFile: async () => undefined,
        exists: async () => false,
      },
      makeTimeline(timelineLook({ captionFontFile: 'C:/Windows/Fonts/arial.ttf' })),
    );
    expect(result.timeline.look?.captionFontFile).toBeNull();
    expect(result.warnings.join(' ')).toContain('missing on disk');
  });

  it('does nothing when the timeline has no look', async () => {
    const result = await stageFonts(
      {
        mkdirp: async () => {
          throw new Error('should not run');
        },
        readFile: async () => new Uint8Array(),
        writeFile: async () => undefined,
      },
      makeTimeline(undefined),
    );
    expect(result.copied).toEqual([]);
    expect(result.timeline.look).toBeUndefined();
  });
});

describe('compiler integration', () => {
  it('burns styled captions with a relative fontsdir', () => {
    const compiled = compileTimeline(makeTimeline(timelineLook({ captionFontFile: 'fonts/arial.ttf' })), X264);
    expect(compiled.filterGraph).toContain("subtitles='captions.ass'");
    expect(compiled.filterGraph).toContain("fontsdir='fonts'");
    expect(compiled.filterGraph).not.toContain('captions.srt');
  });

  it('keeps the plain SRT path when the look is absent', () => {
    const compiled = compileTimeline(makeTimeline(undefined), X264);
    expect(compiled.filterGraph).toContain("subtitles='captions.srt'");
    expect(compiled.filterGraph).toContain('force_style=');
  });

  it('applies the grade before the effects', () => {
    const compiled = compileTimeline(makeTimeline(timelineLook()), X264);
    expect(compiled.filterGraph.indexOf('eq=')).toBeLessThan(compiled.filterGraph.indexOf('vignette='));
  });

  it('draws a text watermark last', () => {
    const compiled = compileTimeline(
      makeTimeline(
        timelineLook({
          watermark: { ...DEFAULT_WATERMARK, enabled: true, text: 'Lowend', sizePct: 5, marginPct: 4 },
          watermarkFontFile: 'fonts/arial.ttf',
        }),
      ),
      X264,
    );
    expect(compiled.filterGraph).toContain("drawtext=text='Lowend'");
    expect(compiled.filterGraph).toContain("fontfile='fonts/arial.ttf'");
    expect(compiled.filterGraph.indexOf('drawtext')).toBeGreaterThan(compiled.filterGraph.indexOf('vignette='));
    expect(compiled.filterGraph).toContain('format=yuv420p[vout]');
  });

  it('adds the logo as a looped input and overlays it', () => {
    const compiled = compileTimeline(
      makeTimeline(
        timelineLook({
          watermark: { ...DEFAULT_WATERMARK, enabled: true, kind: 'logo', logoPath: 'C:/out/p1/logo.png', sizePct: 8 },
          logoPath: 'C:/out/p1/logo.png',
        }),
      ),
      X264,
    );
    expect(compiled.args.join(' ')).toContain('-loop 1 -i C:/out/p1/logo.png');
    expect(compiled.filterGraph).toContain('overlay=');
    expect(compiled.filterGraph).toContain('[wmlogo]format=yuv420p[vout]');
  });

  it('produces the same filters for a vertical timeline', () => {
    const vertical = makeTimeline(timelineLook({ captionFontFile: 'fonts/arial.ttf' }), {
      width: 1080,
      height: 1920,
      aspect: '9:16',
    });
    const compiled = compileTimeline(vertical, X264);
    expect(compiled.filterGraph).toContain('scale=1080:1920');
    expect(compiled.filterGraph).toContain("fontsdir='fonts'");
    expect(compiled.filterGraph).toContain("subtitles='captions.ass'");
  });

  it('scales the caption font with the vertical frame', () => {
    const cues = captionCues(WORDS, 3);
    const wide = buildAss(cues, DEFAULT_CAPTIONS, { width: 1920, height: 1080 });
    const tall = buildAss(cues, DEFAULT_CAPTIONS, { width: 1080, height: 1920 });
    const fontSize = (ass: string) =>
      Number(
        ass
          .split('\n')
          .find((line) => line.startsWith('Style: Caption'))!
          .split(',')[2],
      );
    expect(fontSize(tall)).toBeGreaterThan(fontSize(wide));
  });
});

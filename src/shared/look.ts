// "Look" contract: style presets, colour grade, film effects, caption styling and
// the watermark. Shared by the main process, the worker and the renderer; every
// value here ends up in the rendered MP4 (16:9 and 9:16 alike).

export type StylePresetId = 'cinematic' | 'storybook' | 'noir' | 'pastel' | 'documentary' | 'retro';

export const STYLE_PRESET_IDS: readonly StylePresetId[] = [
  'cinematic',
  'storybook',
  'noir',
  'pastel',
  'documentary',
  'retro',
];

/** Video types an automatic grade can be derived from. */
export type LookVideoType = 'sleep' | 'story' | 'horror' | 'vertical' | 'kids' | 'documentary';

export const LOOK_VIDEO_TYPES: readonly LookVideoType[] = [
  'sleep',
  'story',
  'horror',
  'vertical',
  'kids',
  'documentary',
];

export type GradeMode = 'off' | 'auto' | 'custom' | 'reference';

export interface GradeSwatch {
  r: number;
  g: number;
  b: number;
}

/** Manual colour knobs; every mode is resolved into these before rendering. */
export interface GradeKnobs {
  /** -0.3 .. 0.3 */
  brightness: number;
  /** 0.5 .. 1.6 */
  contrast: number;
  /** 0 .. 2 */
  saturation: number;
  /** -1 (cool) .. 1 (warm) */
  temperature: number;
  /** -1 (green) .. 1 (magenta) */
  tint: number;
}

export interface LookGrade extends GradeKnobs {
  mode: GradeMode;
  /** Which video type `auto` follows. */
  videoType: LookVideoType;
  /** Frame the grade was matched from (reference mode). */
  referencePath: string | null;
  /** Average colour measured from that frame. */
  referenceSwatch: GradeSwatch | null;
}

export interface LookEffects {
  /** Film grain strength, 0 = off, max 40. */
  grain: number;
  /** Vignette strength 0 = off .. 1. */
  vignette: number;
  /** Letterbox bar height as a fraction of the frame height, 0 = off. */
  letterbox: number;
}

export type CaptionStyleId = 'karaoke' | 'pill' | 'boxed' | 'bold-pop' | 'cinematic' | 'minimal' | 'neon' | 'outline';

export const CAPTION_STYLE_IDS: readonly CaptionStyleId[] = [
  'karaoke',
  'pill',
  'boxed',
  'bold-pop',
  'cinematic',
  'minimal',
  'neon',
  'outline',
];

export type CaptionPosition = 'top' | 'middle' | 'bottom';

export interface CaptionLook {
  enabled: boolean;
  style: CaptionStyleId;
  /** Font family name used by the ASS renderer. */
  font: string;
  /** Cap height as a percentage of the frame height (2 .. 12). */
  sizePct: number;
  position: CaptionPosition;
  color: string;
  /** Karaoke / pop highlight colour. */
  highlightColor: string;
  backgroundColor: string;
  /** 0 = transparent box, 1 = solid. */
  backgroundOpacity: number;
  outlineColor: string;
  outlineWidth: number;
  uppercase: boolean;
  /** Words per caption line (2 .. 6). */
  maxWords: number;
}

export type WatermarkPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'middle-left'
  | 'center'
  | 'middle-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export const WATERMARK_POSITIONS: readonly WatermarkPosition[] = [
  'top-left',
  'top-center',
  'top-right',
  'middle-left',
  'center',
  'middle-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
];

export interface WatermarkLook {
  enabled: boolean;
  kind: 'text' | 'logo';
  text: string;
  /** Absolute path to a PNG/JPEG logo. */
  logoPath: string | null;
  position: WatermarkPosition;
  /** Text height / logo width as a percentage of the frame width (2 .. 25). */
  sizePct: number;
  /** 0 .. 1 */
  opacity: number;
  /** Distance from the edge as a percentage of the frame width (0 .. 20). */
  marginPct: number;
  color: string;
  font: string;
}

export interface LookSettings {
  version: 1;
  /** Preset the settings were last taken from, for display. */
  preset: StylePresetId | 'custom';
  grade: LookGrade;
  effects: LookEffects;
  captions: CaptionLook;
  watermark: WatermarkLook;
}

/** A style the user saved: a name, a description and/or reference images. */
export interface MyStyle {
  id: string;
  name: string;
  description: string;
  /** Extra prompt language applied to every scene prompt. */
  promptSuffix: string;
  /** 1–6 reference images (absolute paths). */
  referenceImages: string[];
  grade: LookGrade;
  effects: LookEffects;
  captions: CaptionLook;
  watermark: WatermarkLook;
  createdAt: number;
}

export interface MyStyleInput {
  id?: string;
  name: string;
  description?: string;
  promptSuffix?: string;
  referenceImages?: string[];
  grade: LookGrade;
  effects: LookEffects;
  captions: CaptionLook;
  watermark: WatermarkLook;
}

export const MAX_REFERENCE_IMAGES = 6;

export const DEFAULT_GRADE: LookGrade = {
  mode: 'auto',
  videoType: 'story',
  brightness: 0,
  contrast: 1,
  saturation: 1,
  temperature: 0,
  tint: 0,
  referencePath: null,
  referenceSwatch: null,
};

export const DEFAULT_EFFECTS: LookEffects = { grain: 0, vignette: 0, letterbox: 0 };

export const DEFAULT_CAPTIONS: CaptionLook = {
  enabled: true,
  style: 'pill',
  font: 'Arial',
  sizePct: 5.5,
  position: 'bottom',
  color: '#ffffff',
  highlightColor: '#ffd166',
  backgroundColor: '#0b1220',
  backgroundOpacity: 0.55,
  outlineColor: '#000000',
  outlineWidth: 1,
  uppercase: false,
  maxWords: 3,
};

export const DEFAULT_WATERMARK: WatermarkLook = {
  enabled: false,
  kind: 'text',
  text: '',
  logoPath: null,
  position: 'bottom-right',
  sizePct: 4,
  opacity: 0.6,
  marginPct: 4,
  color: '#ffffff',
  font: 'Arial',
};

export const DEFAULT_LOOK: LookSettings = {
  version: 1,
  preset: 'cinematic',
  grade: { ...DEFAULT_GRADE },
  effects: { ...DEFAULT_EFFECTS },
  captions: { ...DEFAULT_CAPTIONS },
  watermark: { ...DEFAULT_WATERMARK },
};

/** What the Look tab preview needs from main (a thumbnail of the current scene). */
export interface LookPreviewFrame {
  imageDataUrl: string | null;
  width: number;
  height: number;
}

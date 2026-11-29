// Captions as an ASS script. ASS (not SRT) because the styles need real font
// control, boxes, outlines, per-word karaoke timing and positions that scale
// with the frame. Pure: it returns text, the renderer writes it next to the MP4.
import type { CaptionLook, CaptionPosition, CaptionStyleId } from '../../shared/look';
import type { CaptionWord } from '../../shared/timeline';

export interface CaptionCue {
  start: number;
  end: number;
  words: CaptionWord[];
  text: string;
}

/** Group words into short caption lines, breaking on punctuation and gaps. */
export function captionCues(words: CaptionWord[], maxWords = 3): CaptionCue[] {
  const limit = Math.max(1, Math.min(8, Math.round(maxWords)));
  const cues: CaptionCue[] = [];
  let current: CaptionWord[] = [];

  const flush = () => {
    if (current.length === 0) return;
    cues.push({
      start: current[0].start,
      end: current[current.length - 1].end,
      words: current,
      text: current.map((word) => word.text).join(' '),
    });
    current = [];
  };

  for (const word of words) {
    if (!word.text.trim()) continue;
    if (current.length > 0) {
      const previous = current[current.length - 1];
      const gap = word.start - previous.end;
      if (current.length >= limit || gap > 0.9) flush();
    }
    current.push(word);
    if (/[.!?…]["'”’)]?$/.test(word.text) && current.length >= Math.min(2, limit)) flush();
  }
  flush();
  return cues;
}

const POSITION_ALIGNMENT: Record<CaptionPosition, number> = { top: 8, middle: 5, bottom: 2 };

/** Seconds → ASS timestamp `H:MM:SS.cc`. */
export function assTime(seconds: number): string {
  const total = Math.max(0, seconds);
  const cs = Math.round((total % 1) * 100);
  const s = Math.floor(total) % 60;
  const m = Math.floor(total / 60) % 60;
  const h = Math.floor(total / 3600);
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return h + ':' + pad(m) + ':' + pad(s) + '.' + pad(Math.min(99, cs));
}

/** `#rrggbb` → ASS `&H00BBGGRR`. */
export function assColor(hex: string, opacity = 1): string {
  const match = /^#?([0-9a-f]{6})$/i.exec((hex ?? '').trim());
  const value = match ? match[1] : 'ffffff';
  const r = value.slice(0, 2);
  const g = value.slice(2, 4);
  const b = value.slice(4, 6);
  const alpha = Math.round((1 - Math.max(0, Math.min(1, opacity))) * 255);
  const hex2 = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');
  return '&H' + hex2(alpha) + b + g + r;
}

interface StyleSpec {
  bold: number;
  italic: number;
  /** Outline width multiplier applied to the user's outlineWidth. */
  outline: number;
  /** 1 = outline+shadow, 3 = opaque box. */
  borderStyle: 1 | 3;
  shadow: number;
  /** Extra spacing (px at the frame height). */
  spacing: number;
  /** Blur for the glow effect. */
  blur: number;
  /** Scale-in animation for "pop" styles. */
  pop: boolean;
  /** Per-word karaoke highlight. */
  karaoke: boolean;
  /** Box padding, applied as border width for BorderStyle 3. */
  padding: number;
}

export const CAPTION_STYLES: Record<CaptionStyleId, StyleSpec> = {
  karaoke: {
    bold: 1,
    italic: 0,
    outline: 1,
    borderStyle: 1,
    shadow: 1,
    spacing: 0,
    blur: 0,
    pop: false,
    karaoke: true,
    padding: 0,
  },
  pill: {
    bold: 1,
    italic: 0,
    outline: 0,
    borderStyle: 3,
    shadow: 0,
    spacing: 0.4,
    blur: 0,
    pop: false,
    karaoke: false,
    padding: 0.55,
  },
  boxed: {
    bold: 0,
    italic: 0,
    outline: 0,
    borderStyle: 3,
    shadow: 0,
    spacing: 0,
    blur: 0,
    pop: false,
    karaoke: false,
    padding: 0.4,
  },
  'bold-pop': {
    bold: 1,
    italic: 0,
    outline: 1.4,
    borderStyle: 1,
    shadow: 1,
    spacing: 0,
    blur: 0,
    pop: true,
    karaoke: false,
    padding: 0,
  },
  cinematic: {
    bold: 0,
    italic: 0,
    outline: 0.6,
    borderStyle: 1,
    shadow: 2,
    spacing: 2.2,
    blur: 0,
    pop: false,
    karaoke: false,
    padding: 0,
  },
  minimal: {
    bold: 0,
    italic: 0,
    outline: 0,
    borderStyle: 1,
    shadow: 3,
    spacing: 0.2,
    blur: 0,
    pop: false,
    karaoke: false,
    padding: 0,
  },
  neon: {
    bold: 1,
    italic: 0,
    outline: 1.2,
    borderStyle: 1,
    shadow: 0,
    spacing: 1,
    blur: 6,
    pop: false,
    karaoke: false,
    padding: 0,
  },
  outline: {
    bold: 1,
    italic: 0,
    outline: 2,
    borderStyle: 1,
    shadow: 0,
    spacing: 0,
    blur: 0,
    pop: false,
    karaoke: false,
    padding: 0,
  },
};

export function captionStyleSpec(style: CaptionStyleId): StyleSpec {
  return CAPTION_STYLES[style] ?? CAPTION_STYLES.pill;
}

/** Font size in pixels for the ASS `PlayResY` coordinate space. */
export function captionFontPx(look: CaptionLook, height: number): number {
  return Math.max(10, Math.round((Math.max(2, Math.min(12, look.sizePct)) / 100) * height));
}

/** Bottom/top margin so the line never touches the frame edge. */
export function captionMarginPx(look: CaptionLook, height: number): number {
  const base = Math.round(height * 0.04);
  return look.position === 'middle' ? 0 : base;
}

export interface AssOptions {
  width: number;
  height: number;
  /** Only render cues that start before this (preview builds). */
  durationSec?: number;
}

/**
 * Build the complete .ass file. One `Style: Caption` line carries the look; the
 * per-cue lines only add karaoke timing or the pop animation.
 */
export function buildAss(cues: CaptionCue[], look: CaptionLook, options: AssOptions): string {
  const spec = captionStyleSpec(look.style);
  const fontPx = captionFontPx(look, options.height);
  const margin = captionMarginPx(look, options.height);
  const alignment = POSITION_ALIGNMENT[look.position];
  const outline = Math.max(0, look.outlineWidth * spec.outline * (options.height / 1080) * 2.2);
  const padding = spec.borderStyle === 3 ? Math.max(4, fontPx * spec.padding * 0.5) : 0;
  const border = spec.borderStyle === 3 ? padding : Math.max(0, outline);
  const shadow = spec.shadow;
  const spacing = spec.spacing * (options.height / 1080) * 4;
  const primary = assColor(spec.karaoke ? look.highlightColor : look.color, 1);
  const secondary = assColor(spec.karaoke ? look.color : look.color, 1);
  const outlineColor = assColor(spec.karaoke ? look.color : look.outlineColor, 1);
  const backColor =
    spec.borderStyle === 3
      ? assColor(look.backgroundColor, look.backgroundOpacity)
      : assColor(look.backgroundColor, look.backgroundOpacity * 0.6);
  const bold = spec.bold ? -1 : 0;
  const italic = spec.italic ? -1 : 0;

  const header = [
    '[Script Info]',
    'ScriptType: v4.00+',
    'PlayResX: ' + options.width,
    'PlayResY: ' + options.height,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic,' +
      ' Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL,' +
      ' MarginR, MarginV, Encoding',
    [
      'Style: Caption',
      look.font || 'Arial',
      String(fontPx),
      primary,
      secondary,
      outlineColor,
      backColor,
      String(bold),
      String(italic),
      '0',
      '0',
      '100',
      '100',
      spacing.toFixed(1),
      '0',
      String(spec.borderStyle),
      border.toFixed(1),
      String(shadow),
      String(alignment),
      String(Math.round(options.width * 0.05)),
      String(Math.round(options.width * 0.05)),
      String(margin),
      '1',
    ].join(','),
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const limit = options.durationSec ?? Number.POSITIVE_INFINITY;
  const events: string[] = [];
  for (const cue of cues) {
    if (cue.start >= limit) continue;
    const end = Math.min(cue.end, limit);
    if (end <= cue.start) continue;
    const text = renderCueText(cue, look, spec);
    events.push(
      'Dialogue: 0,' +
        assTime(cue.start) +
        ',' +
        assTime(end) +
        ',Caption,,0,0,0,,' +
        (spec.pop ? '{\\fad(60,60)}' : '') +
        text,
    );
  }

  return header.concat(events).join('\n') + '\n';
}

function renderCueText(cue: CaptionCue, look: CaptionLook, spec: StyleSpec): string {
  const words = cue.words.length > 0 ? cue.words : [{ text: cue.text, start: cue.start, end: cue.end }];
  const upper = (value: string) => (look.uppercase ? value.toUpperCase() : value);

  if (spec.karaoke) {
    // \k durations are in centiseconds; the highlight colour is PrimaryColour.
    return words
      .map((word) => {
        const cs = Math.max(1, Math.round((word.end - word.start) * 100));
        return '{\\k' + cs + '}' + upper(word.text);
      })
      .join(' ');
  }
  if (spec.pop) {
    const inner = '{\\fscx108\\fscy108\\t(0,120,\\fscx100\\fscy100)}' + upper(cue.text);
    return inner;
  }
  if (spec.blur > 0) {
    return '{' + '\\blur' + spec.blur + '}' + upper(cue.text);
  }
  return upper(cue.text);
}

/** True when a caption track would be produced at all. */
export function captionsActive(look: CaptionLook | null | undefined, words: CaptionWord[] | undefined): boolean {
  return Boolean(look?.enabled) && Boolean(words && words.length > 0);
}

// Film effects (grain, vignette, letterbox) and the watermark layout. Both are
// pure FFmpeg filter builders, so the Look tab preview and the render command
// cannot disagree.
import type { LookEffects, WatermarkLook, WatermarkPosition } from '../../shared/look';

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/** Even pixel size: H.264 rejects odd dimensions. */
function even(value: number): number {
  return Math.max(2, Math.round(value / 2) * 2);
}

export function clampEffects(effects: LookEffects | null | undefined): LookEffects {
  return {
    grain: Math.round(clamp(effects?.grain ?? 0, 0, 40)),
    vignette: clamp(effects?.vignette ?? 0, 0, 1),
    letterbox: clamp(effects?.letterbox ?? 0, 0, 0.2),
  };
}

export function effectsActive(effects: LookEffects | null | undefined): boolean {
  const e = clampEffects(effects);
  return e.grain > 0 || e.vignette > 0 || e.letterbox > 0;
}

/**
 * Grain, vignette and letterbox in one chain.
 *
 * Grain uses `noise` with a fixed seed so two runs of the same timeline produce
 * the same file. Vignette strength maps to the `vignette` angle. Letterbox is a
 * real scale-and-pad: the picture is fitted into the reduced frame and black bars
 * are padded back, so the aspect ratio is preserved instead of cropped.
 */
export function effectsFilter(
  effects: LookEffects | null | undefined,
  size: { width: number; height: number },
): string {
  const e = clampEffects(effects);
  const parts: string[] = [];

  if (e.letterbox > 0) {
    const bar = Math.round((size.height * e.letterbox) / 2);
    const inner = even(Math.max(2, size.height - bar * 2));
    parts.push(
      'scale=' +
        size.width +
        ':' +
        inner +
        ':force_original_aspect_ratio=decrease,pad=' +
        size.width +
        ':' +
        size.height +
        ':(ow-iw)/2:(oh-ih)/2:black',
    );
  }
  if (e.vignette > 0) {
    const angle = (Math.PI / (5 - e.vignette * 2.2)).toFixed(3);
    parts.push('vignette=angle=' + angle + ':mode=forward');
  }
  if (e.grain > 0) {
    const strength = Math.max(1, Math.round((e.grain / 40) * 22));
    parts.push('noise=alls=' + strength + ':allf=t:all_seed=7');
  }
  return parts.join(',');
}

export interface WatermarkLayout {
  /** Overlay x expression (with `M` for the margin). */
  x: string;
  /** Overlay y expression (with `M` for the margin). */
  y: string;
}

const MARGIN = '@M@';

/** Overlay position expressions for a 3×3 grid with an edge margin. */
export function watermarkLayout(position: WatermarkPosition): WatermarkLayout {
  const vertical = position.startsWith('top') ? 'top' : position.startsWith('bottom') ? 'bottom' : 'middle';
  const horizontal = position.endsWith('left') ? 'left' : position.endsWith('right') ? 'right' : 'center';

  const x = horizontal === 'left' ? MARGIN : horizontal === 'right' ? 'W-w-' + MARGIN : '(W-w)/2';
  const y = vertical === 'top' ? MARGIN : vertical === 'bottom' ? 'H-h-' + MARGIN : '(H-h)/2';
  return { x, y };
}

/** Fill the margin placeholder with real pixels. */
export function fillMargin(expression: string, marginPx: number): string {
  return expression.split(MARGIN).join(String(Math.round(marginPx)));
}

/** Pixel margin for a frame width. */
export function watermarkMarginPx(marginPct: number, width: number): number {
  return Math.round((clamp(marginPct, 0, 20) / 100) * width);
}

/** A watermark that has something to draw, with every value clamped. */
export function clampWatermark(look: WatermarkLook | null | undefined): WatermarkLook | null {
  if (!look?.enabled) return null;
  const text = (look.text ?? '').trim();
  if (look.kind === 'text' && !text) return null;
  if (look.kind === 'logo' && !look.logoPath) return null;
  return {
    ...look,
    text,
    sizePct: clamp(look.sizePct, 2, 25),
    opacity: clamp(look.opacity, 0, 1),
    marginPct: clamp(look.marginPct, 0, 20),
  };
}

/**
 * Two filter-graph nodes that stamp a logo onto the picture: the logo is scaled,
 * made semi-transparent and then overlaid. The caller adds the logo as an input
 * (`-loop 1 -i logo.png`), so it covers the whole video.
 */
export function logoOverlayFilters(options: {
  baseLabel: string;
  inputIndex: number;
  width: number;
  look: WatermarkLook;
  outLabel: string;
}): string[] {
  const { look, width } = options;
  const targetW = even(Math.max(2, Math.round((look.sizePct / 100) * width)));
  const margin = watermarkMarginPx(look.marginPct, width);
  const layout = watermarkLayout(look.position);
  const x = fillMargin(layout.x, margin);
  const y = fillMargin(layout.y, margin);
  return [
    '[' +
      options.inputIndex +
      ':v]scale=' +
      targetW +
      ':-1,format=rgba,colorchannelmixer=aa=' +
      look.opacity.toFixed(2) +
      '[wmlogo]',
    '[' + options.baseLabel + '][wmlogo]overlay=' + x + ':' + y + '[' + options.outLabel + ']',
  ];
}

/** `#rrggbb` + alpha → the `0xrrggbb@0.55` form FFmpeg understands. */
export function toFfmpegColor(hex: string, opacity = 1): string {
  const match = /^#?([0-9a-f]{6})$/i.exec((hex ?? '').trim());
  const value = match ? match[1].toLowerCase() : 'ffffff';
  const alpha = clamp(opacity, 0, 1);
  return alpha >= 1 ? '0x' + value : '0x' + value + '@' + alpha.toFixed(2);
}

/** Escape a string for a drawtext text= parameter. */
export function escapeDrawText(text: string): string {
  return (text ?? '')
    .replace(/\\/g, '\\\\\\\\')
    .replace(/'/g, "\\\\\\'")
    .replace(/:/g, '\\:')
    .replace(/%/g, '\\%')
    .replace(/\n/g, '\\n');
}

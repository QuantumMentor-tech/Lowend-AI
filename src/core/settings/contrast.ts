// WCAG 2.1 contrast checker for Appearance settings.

export function parseHexColor(hex: string): [number, number, number] | null {
  const cleaned = String(hex ?? '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return [
      parseInt(cleaned.slice(0, 2), 16),
      parseInt(cleaned.slice(2, 4), 16),
      parseInt(cleaned.slice(4, 6), 16),
    ];
  }
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return [
      parseInt(cleaned[0]! + cleaned[0]!, 16),
      parseInt(cleaned[1]! + cleaned[1]!, 16),
      parseInt(cleaned[2]! + cleaned[2]!, 16),
    ];
  }
  return null;
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(hexA: string, hexB: string): number {
  const rgbA = parseHexColor(hexA);
  const rgbB = parseHexColor(hexB);
  if (!rgbA || !rgbB) return 0;
  const lA = relativeLuminance(rgbA);
  const lB = relativeLuminance(rgbB);
  const lighter = Math.max(lA, lB);
  const darker = Math.min(lA, lB);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

export interface ContrastCheckResult {
  ok: boolean;
  ratio: number;
  minRatio: number;
  message: string;
}

export function isContrastReadable(
  backgroundHex: string,
  textHex: string,
  minRatio = 4.5,
): ContrastCheckResult {
  const ratio = contrastRatio(backgroundHex, textHex);
  if (ratio <= 0) {
    return {
      ok: false,
      ratio: 0,
      minRatio,
      message: 'Invalid hex color format; use #RRGGBB.',
    };
  }
  if (ratio < minRatio) {
    return {
      ok: false,
      ratio,
      minRatio,
      message: `Unreadable contrast ratio (${ratio}:1). Minimum required is ${minRatio}:1.`,
    };
  }
  return {
    ok: true,
    ratio,
    minRatio,
    message: `Readable contrast (${ratio}:1).`,
  };
}

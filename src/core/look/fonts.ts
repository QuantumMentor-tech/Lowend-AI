// Font lookup for burned-in text. libass (the `subtitles` filter) and drawtext
// both need a real file on disk, and a static FFmpeg build on Windows often
// cannot find "Arial" by name. So the app resolves the family to a file once and
// passes both the family and the folder to FFmpeg.
import path from 'node:path';
import type { CaptionLook, WatermarkLook } from '../../shared/look';
import { FONT_CANDIDATES, candidatesFor, type FontCandidate } from './font-families';

export { FONT_CANDIDATES, candidatesFor, type FontCandidate };

/** Directories a font may live in, per platform. */
export function fontDirs(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): string[] {
  if (platform === 'win32') {
    const root = env.WINDIR || 'C:\\Windows';
    return [path.join(root, 'Fonts'), path.join(env.LOCALAPPDATA || '', 'Microsoft', 'Windows', 'Fonts')].filter(
      Boolean,
    );
  }
  if (platform === 'darwin') {
    return [
      '/System/Library/Fonts',
      '/System/Library/Fonts/Supplemental',
      '/Library/Fonts',
      path.join(env.HOME || '', 'Library/Fonts'),
    ];
  }
  return ['/usr/share/fonts', '/usr/local/share/fonts', path.join(env.HOME || '', '.local/share/fonts')];
}

export interface ResolvedFont {
  family: string;
  /** Absolute file, or null when nothing was found. */
  file: string | null;
  /** Folder containing the file (handed to libass as `fontsdir`). */
  dir: string | null;
}

export interface FontResolveDeps {
  exists(file: string): Promise<boolean>;
  /** Directory entries for a folder; empty when it does not exist. */
  list(dir: string): Promise<string[]>;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
}

/** Find a usable file for a family. Never throws; `file: null` means "system default". */
export async function resolveFont(family: string, deps: FontResolveDeps): Promise<ResolvedFont> {
  const wanted = (family ?? '').trim();
  const files = candidatesFor(wanted).map((file) => file.toLowerCase());
  const dirs = fontDirs(deps.platform, deps.env);

  for (const dir of dirs) {
    if (!dir) continue;
    let entries: string[];
    try {
      entries = await deps.list(dir);
    } catch {
      continue;
    }
    const byName = new Map(entries.map((entry) => [entry.toLowerCase(), entry]));
    for (const candidate of files) {
      const hit = byName.get(candidate);
      if (!hit) continue;
      const file = path.join(dir, hit);
      if (await deps.exists(file)) return { family: wanted || 'Arial', file, dir };
    }
  }

  // Font folders can be nested (Linux distributions especially); a shallow scan
  // of one level down is enough for the common layouts.
  for (const dir of dirs) {
    if (!dir) continue;
    let entries: string[];
    try {
      entries = await deps.list(dir);
    } catch {
      continue;
    }
    for (const entry of entries.slice(0, 400)) {
      if (!/\.(ttf|otf)$/i.test(entry)) continue;
      if (!files.includes(entry.toLowerCase())) continue;
      const nested = path.join(dir, entry);
      if (await deps.exists(nested)) return { family: wanted || 'Arial', file: nested, dir };
    }
  }

  return { family: wanted || 'Arial', file: null, dir: null };
}

/** The font a caption style will use. */
export function captionFontFamily(captions: CaptionLook | null | undefined): string {
  return (captions?.font ?? 'Arial').trim() || 'Arial';
}

/** The font a text watermark will use. */
export function watermarkFontFamily(watermark: WatermarkLook | null | undefined): string {
  return (watermark?.font ?? 'Arial').trim() || 'Arial';
}

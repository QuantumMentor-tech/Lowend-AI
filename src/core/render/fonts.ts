// FFmpeg runs with the output folder as its working directory, so every font a
// filter needs is copied into `<output>/fonts/` first and then referenced by a
// relative path. That keeps Windows drive letters and backslashes out of the
// filter graph (the same rule the subtitle file already follows).
import type { Timeline } from '../../shared/timeline';

export const FONT_FOLDER = 'fonts';

export interface StageFontsDeps {
  mkdirp(dir: string): Promise<void>;
  readFile(file: string): Promise<Uint8Array>;
  writeFile(file: string, data: Uint8Array): Promise<void>;
  exists?(file: string): Promise<boolean>;
}

export interface StagedFonts {
  /** Timeline with the font references rewritten to `fonts/<name>`. */
  timeline: Timeline;
  /** Source files that were copied. */
  copied: string[];
  /** Warnings worth logging (a font that could not be copied). */
  warnings: string[];
}

function baseName(file: string): string {
  const index = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'));
  return index >= 0 ? file.slice(index + 1) : file;
}

function dirName(file: string): string {
  const index = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'));
  return index > 0 ? file.slice(0, index) : '';
}

/**
 * Copy the caption and watermark fonts next to the output and point the timeline
 * at the copies. A font that cannot be copied is dropped instead of failing the
 * render: the filter then falls back to the system default.
 */
export async function stageFonts(deps: StageFontsDeps, timeline: Timeline): Promise<StagedFonts> {
  const look = timeline.look;
  if (!look) return { timeline, copied: [], warnings: [] };

  const copied: string[] = [];
  const warnings: string[] = [];
  const staged = new Map<string, string>();

  const stage = async (file: string): Promise<string | null> => {
    const known = staged.get(file);
    if (known) return known;
    const name = baseName(file);
    if (!name) return null;
    const folder = dirName(timeline.output.mp4Path);
    const target = (folder ? folder + '/' : '') + FONT_FOLDER;
    try {
      if (deps.exists && !(await deps.exists(file))) {
        warnings.push('Font file missing on disk: ' + file);
        return null;
      }
      await deps.mkdirp(target);
      await deps.writeFile(target + '/' + name, await deps.readFile(file));
      const relative = FONT_FOLDER + '/' + name;
      staged.set(file, relative);
      copied.push(file);
      return relative;
    } catch {
      warnings.push('Could not copy the font file: ' + file);
      return null;
    }
  };

  let captionFontFile: string | null = null;
  if (look.captionFontFile) {
    captionFontFile = await stage(look.captionFontFile);
    if (!captionFontFile) warnings.push('Burned captions fall back to the default font.');
  }

  let watermarkFontFile: string | null = null;
  if (look.watermarkFontFile) {
    watermarkFontFile = await stage(look.watermarkFontFile);
    if (!watermarkFontFile) warnings.push('The text watermark falls back to the default font.');
  }

  return {
    timeline: { ...timeline, look: { ...look, captionFontFile, watermarkFontFile } },
    copied,
    warnings,
  };
}

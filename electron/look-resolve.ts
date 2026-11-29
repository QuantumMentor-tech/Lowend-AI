// Main-process side of the Look tab: turns the stored settings (plus an optional
// saved style) into the resolved timeline look, with real font files, so the
// panel and the worker render exactly the same thing.
import { existsSync, promises as fsp } from 'node:fs';
import path from 'node:path';
import type { LookSettings, MyStyle } from '../src/shared/look';
import { resolveLook, type ResolvedLook } from '../src/core/look/service';
import { resolveFont, type ResolvedFont } from '../src/core/look/fonts';

/** Font lookups hit the disk, so each family is resolved once per process. */
const fontCache = new Map<string, Promise<ResolvedFont>>();

export function fontFor(family: string): Promise<ResolvedFont> {
  const key = (family ?? '').trim().toLowerCase() || 'arial';
  const cached = fontCache.get(key);
  if (cached) return cached;
  const pending = resolveFont(family, {
    exists: (file) =>
      fsp.access(file).then(
        () => true,
        () => false,
      ),
    list: (dir) => fsp.readdir(dir).catch(() => [] as string[]),
  });
  fontCache.set(key, pending);
  return pending;
}

/**
 * Resolve settings into the timeline look. Font lookup is asynchronous, so this
 * is the async wrapper the IPC handlers use; the pure resolver stays sync.
 */
export async function resolveLookFor(
  settings: LookSettings,
  options: { myStyle?: MyStyle | null; exists?: (file: string) => boolean } = {},
): Promise<ResolvedLook> {
  const fonts = new Map<string, string | null>();

  for (const family of [settings.captions.font, settings.watermark.font]) {
    if (!family || fonts.has(family)) continue;
    const resolved = await fontFor(family);
    fonts.set(family, resolved.file);
  }

  return resolveLook(settings, {
    myStyle: options.myStyle ?? null,
    deps: {
      fontFile: (family) => fonts.get(family) ?? null,
      exists: options.exists ?? existsSync,
    },
  });
}

/** Where reference images for a project are copied. */
export function referenceDir(outputDir: string, projectId: string): string {
  const safe = projectId.replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 80) || 'project';
  return path.join(outputDir, 'look', safe);
}

// Importing a user's own audio into the library folder. The copy itself is
// injected, so the naming, extension and licence rules are unit-testable.
import type { AudioAssetKind } from '../../shared/music';

const AUDIO_EXTENSIONS = ['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.aac'];

/** 200 MB: a single track or effect; anything larger is almost certainly a mistake. */
export const MAX_IMPORT_BYTES = 200 * 1024 * 1024;

export interface ImportPlan {
  /** `music/<name>` or `sfx/<name>`, relative to the library root. */
  relative: string;
  kind: AudioAssetKind;
  /** Manifest-style id so a saved plan can reference the file. */
  id: string;
  title: string;
  /** Sanitised file name that lands in the folder. */
  fileName: string;
}

export function baseName(file: string): string {
  const index = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'));
  return index >= 0 ? file.slice(index + 1) : file;
}

function stemOf(name: string): string {
  return name.replace(/\.[^.]+$/, '');
}

/** Strip anything that is not safe in a file name across Windows and POSIX. */
export function safeFileName(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^\.+/, '')
    .trim();
  return cleaned || 'audio';
}

export function isAudioFile(file: string): boolean {
  const lower = file.toLowerCase();
  return AUDIO_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/**
 * Work out where an imported file goes. The user picks music or an effect; a
 * file with an unknown extension is rejected rather than silently renamed.
 */
export function planImport(input: {
  path: string;
  kind?: AudioAssetKind;
  sizeBytes?: number;
  title?: string;
}): { ok: true; plan: ImportPlan } | { ok: false; error: string } {
  const name = baseName(input.path);
  if (!name) return { ok: false, error: 'That file has no name.' };
  if (!isAudioFile(name)) {
    return { ok: false, error: 'Choose an MP3, WAV, OGG, M4A, FLAC or AAC file.' };
  }
  if (typeof input.sizeBytes === 'number' && input.sizeBytes > MAX_IMPORT_BYTES) {
    return { ok: false, error: 'That file is larger than 200 MB. Use a shorter clip.' };
  }
  const kind: AudioAssetKind = input.kind === 'sfx' ? 'sfx' : 'music';
  const fileName = safeFileName(name);
  const title = (input.title ?? stemOf(fileName)).trim() || stemOf(fileName) || 'Imported audio';
  const relative = kind + '/' + fileName;
  return {
    ok: true,
    plan: { relative, kind, id: 'local/' + relative.replace(/\.[^.]+$/, ''), title, fileName },
  };
}

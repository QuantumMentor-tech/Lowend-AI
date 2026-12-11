import path from 'node:path';

// Folder architecture for a Studio title. The title names the folder under the
// user's projects root; illegal characters are removed and collisions get a
// numeric suffix. The id mapping lives in SQLite, not in the folder name.
export const STUDIO_TOP_FOLDERS = ['Basic_Data', 'Images_and_Consistency', 'Novel', 'Audio', 'Voices', 'Script', 'Video'] as const;

export const STUDIO_IMAGE_FOLDERS = ['Characters', 'Places', 'Buildings', 'Objects', 'Tools', 'Scenes'] as const;

const ILLEGAL = /[<>:"/\\|?*]/g;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
const MAX_LEN = 120;

/** A folder-safe title. Never returns an empty or reserved Windows name. */
export function sanitizeFolderName(title: string): string {
  let name = String(title ?? '')
    .normalize('NFC')
    .split('')
    .filter((char) => (char.codePointAt(0) ?? 0) >= 32)
    .join('')
    .replace(ILLEGAL, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '');
  if (RESERVED.test(name)) name = `_${name}`;
  name = name.slice(0, MAX_LEN).trim().replace(/[. ]+$/g, '');
  return name || 'Untitled title';
}

/** Pick `Name`, `Name (2)`, ... against a case-insensitive set of taken names. */
export function chooseFolderName(title: string, taken: Iterable<string>): string {
  const base = sanitizeFolderName(title);
  const used = new Set(Array.from(taken, (entry) => entry.toLowerCase()));
  if (!used.has(base.toLowerCase())) return base;
  for (let n = 2; n < 10_000; n++) {
    const candidate = `${base} (${n})`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return `${base} (${Date.now()})`;
}

/** New folder name on rename, ignoring the title's own current folder. */
export function renamedFolderName(current: string, title: string, taken: Iterable<string>): string {
  const others = Array.from(taken).filter((entry) => entry.toLowerCase() !== current.toLowerCase());
  return chooseFolderName(title, others);
}

/** Relative subfolders created for every title. */
export function studioSubfolders(): string[] {
  return [
    ...STUDIO_TOP_FOLDERS.map((name) => name),
    ...STUDIO_IMAGE_FOLDERS.map((name) => `Images_and_Consistency/${name}`),
  ];
}

export function studioFolderPath(root: string, folderName: string): string {
  return path.join(root, folderName);
}

export function masterDocFileName(title: string): string {
  return `${sanitizeFolderName(title)}.docx`;
}

export function masterDocPath(folderPath: string, title: string): string {
  return path.join(folderPath, 'Basic_Data', masterDocFileName(title));
}

/** Strip a directory to its final segment (used for renames and display). */
export function folderBaseName(folderPath: string): string {
  const parts = String(folderPath ?? '').split(/[\\/]+/).filter(Boolean);
  return parts[parts.length - 1] ?? '';
}

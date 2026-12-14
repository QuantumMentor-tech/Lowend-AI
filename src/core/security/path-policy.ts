import fs from 'node:fs';
import path from 'node:path';

export class PathNotAllowedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PathNotAllowedError';
  }
}

export interface PathCheckOptions {
  /** Output paths may not exist yet, but must still resolve inside an allowed root. */
  allowMissing?: boolean;
  kind?: 'any' | 'file' | 'dir';
  label?: string;
}

const MAX_PATH_LENGTH = 4096;

/**
 * Allowlist for paths crossing the IPC boundary. Renderer paths are resolved,
 * canonicalized (including symlinks) and checked against trusted roots.
 */
export class PathPolicy {
  private readonly roots: string[] = [];
  private readonly files = new Set<string>();

  constructor(roots: string[] = [], private readonly platform: NodeJS.Platform = process.platform) {
    for (const root of roots) {
      try {
        this.addRoot(root);
      } catch {
        /* a missing optional root is ignored until it is selected */
      }
    }
  }

  addRoot(root: string): void {
    if (!root) return;
    const canonical = this.canonicalize(root, { allowMissing: true });
    if (!this.roots.some((entry) => this.same(entry, canonical))) this.roots.push(canonical);
  }

  addFile(file: string): void {
    if (!file) return;
    const canonical = this.canonicalize(file, { allowMissing: true });
    this.files.add(this.key(canonical));
  }

  hasRoot(root: string): boolean {
    try {
      const canonical = this.canonicalize(root, { allowMissing: true });
      return this.roots.some((entry) => this.same(entry, canonical));
    } catch {
      return false;
    }
  }

  assertAllowed(raw: unknown, options: PathCheckOptions = {}): string {
    if (typeof raw !== 'string' || raw.trim() === '') {
      throw new PathNotAllowedError(`A valid absolute ${options.label ?? 'path'} is required.`);
    }
    const canonical = this.canonicalize(raw, { allowMissing: options.allowMissing ?? true });
    if (this.files.has(this.key(canonical))) return canonical;
    if (!this.roots.some((root) => this.within(root, canonical))) {
      throw new PathNotAllowedError(
        `The ${options.label ?? 'path'} is outside the folders this app is allowed to use: ${raw}`,
      );
    }
    if (options.kind && options.kind !== 'any') {
      let stat: fs.Stats | null = null;
      try {
        stat = fs.statSync(canonical);
      } catch {
        if (!options.allowMissing) {
          throw new PathNotAllowedError(`The ${options.label ?? 'path'} does not exist: ${raw}`);
        }
      }
      if (stat) {
        if (options.kind === 'file' && !stat.isFile()) {
          throw new PathNotAllowedError(`The ${options.label ?? 'path'} must be a file: ${raw}`);
        }
        if (options.kind === 'dir' && !stat.isDirectory()) {
          throw new PathNotAllowedError(`The ${options.label ?? 'path'} must be a folder: ${raw}`);
        }
      }
    }
    return canonical;
  }

  private canonicalize(raw: string, options: { allowMissing: boolean }): string {
    if (typeof raw !== 'string') throw new PathNotAllowedError('Path must be a string.');
    if (raw.length > MAX_PATH_LENGTH) throw new PathNotAllowedError('Path is too long.');
    if (raw.includes('\0')) throw new PathNotAllowedError('Path contains a NUL byte.');
    if (/^[a-z]+:\/\//i.test(raw)) throw new PathNotAllowedError('URLs are not file paths.');
    if (/^[\\/]{2}[?.][\\/]/.test(raw) || raw.startsWith('\\\\')) {
      throw new PathNotAllowedError('UNC and device paths are not allowed.');
    }
    if (!path.isAbsolute(raw)) {
      throw new PathNotAllowedError(`Path must be absolute: ${raw}`);
    }
    const resolved = path.resolve(raw);
    if (fs.existsSync(resolved)) {
      try {
        return fs.realpathSync.native(resolved);
      } catch {
        return resolved;
      }
    }
    if (!options.allowMissing) {
      throw new PathNotAllowedError(`Path does not exist: ${raw}`);
    }
    // Canonicalize the nearest existing ancestor so ".." and symlinks cannot escape.
    let current = resolved;
    const tail: string[] = [];
    while (!fs.existsSync(current)) {
      const parent = path.dirname(current);
      if (parent === current) break;
      tail.unshift(path.basename(current));
      current = parent;
    }
    let base = current;
    try {
      base = fs.realpathSync.native(current);
    } catch {
      /* keep the resolved ancestor */
    }
    return path.join(base, ...tail);
  }

  private within(root: string, target: string): boolean {
    if (this.same(root, target)) return true;
    const rel = path.relative(root, target);
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
  }

  private same(left: string, right: string): boolean {
    return this.key(left) === this.key(right);
  }

  private key(value: string): string {
    return this.platform === 'win32' ? value.toLowerCase() : value;
  }
}

/** Keys whose string/array values are filesystem paths in IPC payloads. */
const PATH_KEYS = new Set([
  'outputDir',
  'outDir',
  'binPath',
  'modelPath',
  'ffmpegPath',
  'workflow',
  'titleFontPath',
  'logoPath',
  'referencePath',
  'photoPath',
  'scenePath',
  'assetPath',
  'filePath',
  'sourcePath',
  'destination',
  'fontFile',
  'captionFontFile',
  'watermarkFontFile',
  'mp4Path',
  'srtPath',
  'assPath',
  'imgPath',
  'imagePath',
  'audioPath',
  'videoPath',
  'voicePath',
  'musicPath',
  'fontPath',
  'outputPath',
  'outPath',
  'sheetPath',
  'voiceAudioPath',
  'stitchedVideoPath',
  'inputPath',
  'thumbPath',
  'posterPath',
  'sourceFile',
  'targetFile',
  'destPath',
  'tempPath',
  'root',
  'target',
  'folder',
  'dir',
  'path',
  'paths',
  'referenceImages',
  'workDir',
  'cwd',
  'executable',
]);

/** Recursively validates path-looking fields before a handler can touch fs/child_process. */
export function assertPayloadPaths(value: unknown, policy: PathPolicy, depth = 0): void {
  if (value === null || value === undefined) return;
  if (depth > 24) throw new PathNotAllowedError('IPC payload is nested too deeply.');
  if (Array.isArray(value)) {
    for (const entry of value) assertPayloadPaths(entry, policy, depth + 1);
    return;
  }
  if (typeof value !== 'object') return;
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (PATH_KEYS.has(key)) {
      if (typeof entry === 'string') {
        if (entry.trim()) policy.assertAllowed(entry, { label: key, allowMissing: true });
      } else if (Array.isArray(entry)) {
        for (const item of entry) {
          if (typeof item === 'string' && item.trim()) policy.assertAllowed(item, { label: key, allowMissing: true });
        }
      }
    }
    assertPayloadPaths(entry, policy, depth + 1);
  }
}

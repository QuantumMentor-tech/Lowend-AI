// The one place that knows the on-disk data layout. Everything else asks this
// service for a path instead of joining strings itself. Node-only: it never
// imports Electron, so the same code runs in the main process, the worker and
// the tests.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  CONFIG_SCHEMA_VERSION,
  DATA_FOLDER_IDS,
  type DataFolderId,
  type UsageCounters,
} from '../../shared/paths';
import type { DataPaths } from '../../shared/types';

export const APP_FOLDER_NAME = 'Lowend AI Video';
export const PORTABLE_FLAG = 'portable.flag';
export const BOOTSTRAP_FILE = 'data-root.json';

/** Windows refuses paths over 260 chars unless long-path support is on. */
export const MAX_SAFE_PATH = 240;
/** Files above this size are verified by size only when moving data. */
const HASH_VERIFY_LIMIT = 64 * 1024 * 1024;

export interface LayoutInput {
  /** Read-only program folder (app.getAppPath()). */
  appRoot: string;
  /** Default writable root, %LOCALAPPDATA%\<AppName> on Windows. */
  defaultRoot: string;
  /** Folder that holds the bootstrap pointer (Electron userData). */
  bootstrapDir: string;
  /** Portable flag file, normally beside the executable. */
  portableFlagPath: string;
  /** Overrides everything except the portable flag; used by tests. */
  envRoot?: string;
}

export type DataRootSource = 'portable' | 'env' | 'saved' | 'default';
export interface ResolvedLayout {
  paths: DataPaths;
  portable: boolean;
  defaultRoot: string;
  bootstrapPath: string;
  /** Which candidate won; an explicit override means no first-run question. */
  source: DataRootSource;
  issues: string[];
}

export const DATA_FOLDERS: readonly DataFolderId[] = DATA_FOLDER_IDS;

const FOLDER_FIELDS: Record<DataFolderId, keyof DataPaths> = {
  config: 'configDir',
  projects: 'projectsDir',
  seasons: 'seasonsDir',
  library: 'libraryDir',
  assets: 'assetsDir',
  examples: 'examplesDir',
  models: 'modelsDir',
  engines: 'enginesDir',
  tools: 'toolsDir',
  workflows: 'workflowsDir',
  downloads: 'downloadsDir',
  cache: 'cacheDir',
  logs: 'logsDir',
  batches: 'batchesDir',
  shorts: 'shortsDir',
};

/**
 * Reject relative paths, traversal segments and names Windows cannot create.
 * Spaces and non-ASCII names are explicitly allowed.
 */
export function validateRootPath(raw: string): { ok: boolean; path?: string; error?: string } {
  const value = String(raw ?? '').trim();
  if (!value) return { ok: false, error: 'Choose a folder first.' };
  if (!path.isAbsolute(value)) return { ok: false, error: 'Use a full path, for example C:\\Lowend AI data.' };
  const rawSegments = value.split(/[\\/]+/).filter(Boolean);
  if (rawSegments.some((segment) => segment === '..' || segment === '.')) {
    return { ok: false, error: 'The path cannot contain ".." segments.' };
  }
  const normalized = path.normalize(value);
  const segments = normalized.split(/[\\/]+/).filter(Boolean);
  if (segments.some((segment) => segment === '..' || segment === '.')) {
    return { ok: false, error: 'The path cannot contain ".." segments.' };
  }
  if (/[<>:"|?*]/.test(normalized.replace(/^[A-Za-z]:/, ''))) {
    return { ok: false, error: 'The path contains a character Windows does not allow.' };
  }
  if (normalized.length > MAX_SAFE_PATH) {
    return {
      ok: false,
      error: `That path is ${normalized.length} characters. Keep it under ${MAX_SAFE_PATH} so long file names still fit.`,
    };
  }
  return { ok: true, path: normalized };
}

/** Build every path from one data root. Never touches the disk. */
export function buildLayout(appRoot: string, dataRoot: string): DataPaths {
  const root = path.normalize(dataRoot);
  const at = (...parts: string[]) => path.join(root, ...parts);
  const configDir = at('config');
  return {
    appRoot,
    dataRoot: root,
    configDir,
    configPath: path.join(configDir, 'config.json'),
    usagePath: path.join(configDir, 'usage.json'),
    dbPath: path.join(configDir, 'lowend.db'),
    secretsPath: path.join(configDir, 'secrets.json'),
    projectsDir: at('projects'),
    seasonsDir: at('seasons'),
    libraryDir: at('library'),
    assetsDir: at('assets'),
    examplesDir: at('examples'),
    modelsDir: at('models'),
    enginesDir: at('engines'),
    toolsDir: at('tools'),
    workflowsDir: at('workflows'),
    downloadsDir: at('downloads'),
    cacheDir: at('cache'),
    logsDir: at('logs'),
    logsPath: at('logs', 'app.log'),
    batchesDir: at('batches'),
    shortsDir: at('shorts'),
  };
}

export function folderPath(paths: DataPaths, id: DataFolderId): string {
  return String(paths[FOLDER_FIELDS[id]]);
}

/**
 * Create the folders a running app needs right away. The rest are created on
 * first use; a folder that cannot be created is reported, never fatal.
 */
export function ensureCoreFolders(paths: DataPaths): string[] {
  const issues: string[] = [];
  for (const id of ['config', 'logs', 'cache', 'downloads'] as const) {
    const dir = folderPath(paths, id);
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch (err) {
      issues.push(`Could not create ${dir}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return issues;
}

/** Create one folder on demand. Returns the path even when creation failed. */
export function ensureFolder(paths: DataPaths, id: DataFolderId): { path: string; ok: boolean; error?: string } {
  const dir = folderPath(paths, id);
  try {
    fs.mkdirSync(dir, { recursive: true });
    return { path: dir, ok: true };
  } catch (err) {
    return { path: dir, ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export interface DirUsage {
  bytes: number;
  files: number;
}

/** Recursive size of a folder. Missing folders count as zero. */
export function dirUsage(dir: string): DirUsage {
  let bytes = 0;
  let files = 0;
  const walk = (current: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.isFile()) continue;
      try {
        bytes += fs.statSync(full).size;
        files += 1;
      } catch {
        /* a file vanished mid-walk; ignore */
      }
    }
  };
  walk(dir);
  return { bytes, files };
}

export function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

export function writeJsonAtomic(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
}

interface BootstrapFile {
  schemaVersion: number;
  dataRoot: string;
}

/**
 * Work out where user data lives. Order: portable flag (beside the app),
 * explicit env override, saved bootstrap pointer, then the default root.
 */
export function resolveLayout(input: LayoutInput): ResolvedLayout {
  const issues: string[] = [];
  const portable = fs.existsSync(input.portableFlagPath);
  const bootstrapPath = path.join(input.bootstrapDir, BOOTSTRAP_FILE);
  const defaultRoot = path.normalize(input.defaultRoot);
  const candidates: { root: string; from: DataRootSource }[] = [];

  if (portable) candidates.push({ root: path.join(input.appRoot, 'data'), from: 'portable' });
  if (input.envRoot) candidates.push({ root: input.envRoot, from: 'env' });
  const saved = readJson<Partial<BootstrapFile>>(bootstrapPath);
  if (saved && typeof saved.dataRoot === 'string' && saved.dataRoot.trim()) {
    candidates.push({ root: saved.dataRoot, from: 'saved' });
  }
  candidates.push({ root: defaultRoot, from: 'default' });

  for (const candidate of candidates) {
    const check = validateRootPath(candidate.root);
    if (!check.ok || !check.path) {
      issues.push(`${candidate.from} data root rejected: ${check.error ?? 'invalid path'}`);
      continue;
    }
    const paths = buildLayout(input.appRoot, check.path);
    const created = ensureCoreFolders(paths);
    issues.push(...created);
    if (created.length) {
      // A saved root that is now unwritable should not brick the app.
      if (candidate.from === 'saved' || candidate.from === 'env') continue;
    }
    return { paths, portable, defaultRoot, bootstrapPath, source: candidate.from, issues };
  }

  const fallback = buildLayout(input.appRoot, defaultRoot);
  ensureCoreFolders(fallback);
  return { paths: fallback, portable, defaultRoot, bootstrapPath, source: 'default', issues };
}

/** Persist the chosen data root so the next start uses it. */
export function saveDataRoot(bootstrapPath: string, dataRoot: string): void {
  writeJsonAtomic(bootstrapPath, { schemaVersion: CONFIG_SCHEMA_VERSION, dataRoot } satisfies BootstrapFile);
}

export interface LegacyMigrationResult {
  migrated: boolean;
  moved: string[];
  issues: string[];
}

/** Move a file or folder, falling back to copy+delete across volumes. */
function relocate(from: string, to: string): void {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try {
    fs.renameSync(from, to);
    return;
  } catch {
    /* different volume or a lock; copy instead */
  }
  const stat = fs.lstatSync(from);
  if (stat.isDirectory()) {
    fs.cpSync(from, to, { recursive: true, force: false, errorOnExist: false });
  } else {
    fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
  }
  fs.rmSync(from, { recursive: true, force: true });
}

/**
 * One-time upgrade from the old Electron userData tree (Step 12A) to the v2
 * data root. Runs only when no bootstrap pointer exists yet, moves small config
 * files and the big folders once, and records the root so first-run is skipped.
 */
export function migrateLegacyLayout(input: { userDataDir: string; paths: DataPaths; bootstrapPath: string }): LegacyMigrationResult {
  const result: LegacyMigrationResult = { migrated: false, moved: [], issues: [] };
  if (fs.existsSync(input.bootstrapPath)) return result;
  const userData = path.resolve(input.userDataDir);
  const root = path.resolve(input.paths.dataRoot);
  if (userData === root) return result;
  const legacyData = path.join(userData, 'data');
  const hasLegacy =
    fs.existsSync(path.join(legacyData, 'lowend.db')) ||
    fs.existsSync(path.join(legacyData, 'settings.json')) ||
    fs.existsSync(path.join(userData, 'lowend.db')) ||
    fs.existsSync(path.join(userData, 'data', 'secrets.json'));
  if (!hasLegacy) return result;

  const fileMoves: [string, string][] = [
    [path.join(legacyData, 'lowend.db'), input.paths.dbPath],
    [path.join(userData, 'lowend.db'), input.paths.dbPath],
    [path.join(legacyData, 'settings.json'), input.paths.configPath],
    [path.join(userData, 'settings.json'), input.paths.configPath],
    [path.join(legacyData, 'secrets.json'), input.paths.secretsPath],
    [path.join(userData, 'secrets.json'), input.paths.secretsPath],
    [path.join(legacyData, 'models.json'), path.join(input.paths.configDir, 'models.json')],
    [path.join(legacyData, 'broken-links.jsonl'), path.join(input.paths.configDir, 'broken-links.jsonl')],
    [path.join(userData, 'catalog.json'), path.join(input.paths.configDir, 'catalog.json')],
  ];
  const dirMoves: [string, string][] = [
    [path.join(legacyData, 'projects'), input.paths.projectsDir],
    [path.join(userData, 'projects'), input.paths.projectsDir],
    [path.join(userData, 'cache'), input.paths.cacheDir],
    [path.join(userData, 'models'), input.paths.modelsDir],
    [path.join(userData, 'tools'), input.paths.toolsDir],
    [path.join(userData, 'engines'), input.paths.enginesDir],
    [path.join(userData, 'library'), input.paths.libraryDir],
    [path.join(userData, 'logs'), input.paths.logsDir],
  ];

  for (const [from, to] of fileMoves) {
    if (!fs.existsSync(from) || fs.existsSync(to)) continue;
    try {
      relocate(from, to);
      result.moved.push(from);
    } catch (err) {
      result.issues.push(`${from}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  for (const [from, to] of dirMoves) {
    if (!fs.existsSync(from)) continue;
    // The new root may already hold an empty folder from the core bootstrap.
    const targetExists = fs.existsSync(to);
    const targetEmpty = targetExists && fs.readdirSync(to).length === 0;
    if (targetExists && !targetEmpty) continue;
    try {
      if (targetEmpty) fs.rmSync(to, { recursive: true, force: true });
      relocate(from, to);
      result.moved.push(from);
    } catch (err) {
      result.issues.push(`${from}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  result.migrated = result.moved.length > 0;
  if (result.migrated) saveDataRoot(input.bootstrapPath, input.paths.dataRoot);
  return result;
}

export function defaultDataRoot(localAppData: string | undefined, home: string): string {
  const base = localAppData && localAppData.trim() ? localAppData : path.join(home, '.local', 'share');
  return path.join(base, APP_FOLDER_NAME);
}

function hashFile(file: string): string {
  const hash = createHash('sha256');
  hash.update(fs.readFileSync(file));
  return hash.digest('hex');
}

export interface MoveProgress {
  copiedFiles: number;
  copiedBytes: number;
  totalFiles: number;
  totalBytes: number;
}

export interface MoveOptions {
  from: string;
  to: string;
  onProgress?(progress: MoveProgress): void;
  /** Skip these absolute paths (the destination, the bootstrap file). */
  skip?: string[];
}

function isInside(parent: string, child: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Copy a data root, verify every file, and only then report success. The old
 * folder is left in place so a failed move never loses data.
 */
export function moveDataRoot(options: MoveOptions): {
  ok: boolean;
  error?: string;
  copiedBytes: number;
  copiedFiles: number;
  verified: boolean;
} {
  const from = path.resolve(options.from);
  const to = path.resolve(options.to);
  const skip = (options.skip ?? []).map((entry) => path.resolve(entry));

  if (from === to) return { ok: false, error: 'That is already the data folder.', copiedBytes: 0, copiedFiles: 0, verified: false };
  if (isInside(from, to)) return { ok: false, error: 'Choose a folder outside the current data folder.', copiedBytes: 0, copiedFiles: 0, verified: false };
  if (isInside(to, from)) return { ok: false, error: 'The new folder cannot contain the current data folder.', copiedBytes: 0, copiedFiles: 0, verified: false };

  const check = validateRootPath(to);
  if (!check.ok) return { ok: false, error: check.error, copiedBytes: 0, copiedFiles: 0, verified: false };
  if (fs.existsSync(to) && fs.readdirSync(to).length > 0) {
    return {
      ok: false,
      error: 'Choose an empty destination folder. Existing data is never overwritten.',
      copiedBytes: 0,
      copiedFiles: 0,
      verified: false,
    };
  }

  const skipped = (file: string): boolean => skip.some((entry) => isInside(entry, file));

  const entries: { rel: string; size: number }[] = [];
  const collect = (current: string): void => {
    let list: fs.Dirent[];
    try {
      list = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of list) {
      const full = path.join(current, entry.name);
      if (skipped(full)) continue;
      if (entry.isDirectory()) {
        collect(full);
        continue;
      }
      if (!entry.isFile()) continue;
      let size = 0;
      try {
        size = fs.statSync(full).size;
      } catch {
        continue;
      }
      entries.push({ rel: path.relative(from, full), size });
    }
  };
  collect(from);

  const totalFiles = entries.length;
  const totalBytes = entries.reduce((sum, entry) => sum + entry.size, 0);
  let copiedFiles = 0;
  let copiedBytes = 0;
  const failures: string[] = [];

  try {
    fs.mkdirSync(to, { recursive: true });
  } catch (err) {
    return {
      ok: false,
      error: `Could not create ${to}: ${err instanceof Error ? err.message : String(err)}`,
      copiedBytes: 0,
      copiedFiles: 0,
      verified: false,
    };
  }

  for (const entry of entries) {
    const source = path.join(from, entry.rel);
    const target = path.join(to, entry.rel);
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(source, target);
      const copied = fs.statSync(target).size;
      if (copied !== entry.size) {
        failures.push(`${entry.rel}: size ${copied} != ${entry.size}`);
        continue;
      }
      if (entry.size <= HASH_VERIFY_LIMIT) {
        if (hashFile(source) !== hashFile(target)) {
          failures.push(`${entry.rel}: checksum mismatch`);
          continue;
        }
      }
      copiedFiles += 1;
      copiedBytes += copied;
      options.onProgress?.({ copiedFiles, copiedBytes, totalFiles, totalBytes });
    } catch (err) {
      failures.push(`${entry.rel}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (failures.length) {
    return {
      ok: false,
      error: `${failures.length} file(s) could not be copied and verified. The old folder is still in use. First: ${failures[0]}`,
      copiedBytes,
      copiedFiles,
      verified: false,
    };
  }
  return { ok: true, copiedBytes, copiedFiles, verified: true };
}

/** Delete the oldest files in the cache until it fits the cap. */
export function cleanCache(dir: string, capBytes: number): { freedBytes: number; removedFiles: number } {
  const files: { path: string; size: number; mtimeMs: number }[] = [];
  const walk = (current: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.isFile()) continue;
      try {
        const stat = fs.statSync(full);
        files.push({ path: full, size: stat.size, mtimeMs: stat.mtimeMs });
      } catch {
        /* ignore */
      }
    }
  };
  walk(dir);

  let total = files.reduce((sum, file) => sum + file.size, 0);
  if (total <= capBytes) return { freedBytes: 0, removedFiles: 0 };
  files.sort((a, b) => a.mtimeMs - b.mtimeMs);

  let freedBytes = 0;
  let removedFiles = 0;
  for (const file of files) {
    if (total <= capBytes) break;
    try {
      fs.unlinkSync(file.path);
      total -= file.size;
      freedBytes += file.size;
      removedFiles += 1;
    } catch {
      /* a locked file just stays */
    }
  }
  return { freedBytes, removedFiles };
}

export const DEFAULT_USAGE: UsageCounters = {  builds: 0,
  estimatedCostUsd: 0,
  downloads: 0,
  updatedAt: 0,
};

export function readUsage(file: string): UsageCounters {
  const raw = readJson<Partial<UsageCounters>>(file);
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_USAGE };
  const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);
  return {
    builds: Math.floor(num(raw.builds)),
    estimatedCostUsd: Math.round(num(raw.estimatedCostUsd) * 100) / 100,
    downloads: Math.floor(num(raw.downloads)),
    updatedAt: num(raw.updatedAt),
  };
}

export function bumpUsage(file: string, patch: Partial<Omit<UsageCounters, 'updatedAt'>>): UsageCounters {
  const current = readUsage(file);
  const next: UsageCounters = {
    builds: current.builds + Math.floor(patch.builds ?? 0),
    estimatedCostUsd: Math.round((current.estimatedCostUsd + (patch.estimatedCostUsd ?? 0)) * 100) / 100,
    downloads: current.downloads + Math.floor(patch.downloads ?? 0),
    updatedAt: Date.now(),
  };
  writeJsonAtomic(file, next);
  return next;
}

// Storage service: sizes per folder, cache cleaning, usage counters and the
// copy-verify-switch move. Pure filesystem work lives in src/core/paths/layout;
// this file adds the app wiring and keeps a snapshot the UI can render.
import fs from 'node:fs';
import path from 'node:path';
import {
  DATA_FOLDER_IDS,
  type DataFolderId,
  type StorageFolderInfo,
  type StorageSnapshot,
  type UsageCounters,
} from '../src/shared/paths';
import {
  cleanCache,
  dirUsage,
  folderPath,
  moveDataRoot,
  readUsage,
  validateRootPath,
  writeJsonAtomic,
  DEFAULT_USAGE,
} from '../src/core/paths/layout';
import type { AppPaths } from './paths';
import type { Logger } from './logger';
import type { SettingsStore } from './settings-store';

const CLEANABLE: ReadonlySet<DataFolderId> = new Set(['cache', 'downloads', 'logs']);

export interface StorageServiceDeps {
  paths: AppPaths;
  settings: SettingsStore;
  logger: Logger;
  /** Persist a new data root; the caller decides when it takes effect. */
  rememberRoot(dataRoot: string): void;
  /** Has the user already answered the first-run folder question? */
  hasSavedRoot(): boolean;
}

export class StorageService {
  constructor(private readonly deps: StorageServiceDeps) {}

  private paths(): AppPaths {
    return this.deps.paths;
  }

  /** Portable mode keeps everything beside the app, so no question is needed. */
  private firstRunPending(): boolean {
    const paths = this.paths();
    if (paths.portable) return false;
    // An explicit override (tests, managed installs) already answered it.
    if (paths.source === 'env') return false;
    return !this.deps.hasSavedRoot();
  }

  snapshot(): StorageSnapshot {
    const paths = this.paths();
    const folders: StorageFolderInfo[] = [];
    let totalBytes = 0;
    for (const id of DATA_FOLDER_IDS) {
      const dir = folderPath(paths, id);
      const exists = fs.existsSync(dir);
      const usage = exists ? dirUsage(dir) : { bytes: 0, files: 0 };
      totalBytes += usage.bytes;
      folders.push({
        id,
        path: dir,
        exists,
        bytes: usage.bytes,
        files: usage.files,
        cleanable: CLEANABLE.has(id),
      });
    }
    const settings = this.deps.settings.get();
    return {
      appRoot: paths.appRoot,
      dataRoot: paths.dataRoot,
      defaultRoot: paths.defaultRoot,
      portable: paths.portable,
      firstRun: this.firstRunPending(),
      bootstrapPath: paths.bootstrapPath,
      configPath: paths.configPath,
      usagePath: paths.usagePath,
      dbPath: paths.dbPath,
      logsPath: paths.logsPath,
      folders,
      totalBytes,
      cacheCapBytes: settings.storage.cacheCapBytes,
      usage: readUsage(paths.usagePath),
      issues: [...paths.issues],
    };
  }

  open(folder: DataFolderId): string | null {
    if (!DATA_FOLDER_IDS.includes(folder)) return null;
    const dir = folderPath(this.paths(), folder);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  cleanCache(): { freedBytes: number; removedFiles: number } {
    const paths = this.paths();
    const settings = this.deps.settings.get();
    const result = cleanCache(paths.cacheDir, settings.storage.cacheCapBytes);
    if (result.removedFiles) {
      this.deps.logger.info('cache cleaned', result);
    }
    return result;
  }

  setCacheCap(bytes: number): StorageSnapshot {
    const current = this.deps.settings.get();
    this.deps.settings.update({ storage: { ...current.storage, cacheCapBytes: bytes } });
    return this.snapshot();
  }

  readUsage(): UsageCounters {
    return readUsage(this.paths().usagePath);
  }

  resetUsage(): UsageCounters {
    try {
      fs.rmSync(this.paths().usagePath, { force: true });
    } catch {
      /* already gone */
    }
    return { ...DEFAULT_USAGE };
  }

  bumpUsage(patch: Partial<Omit<UsageCounters, 'updatedAt'>>): void {
    try {
      const current = readUsage(this.paths().usagePath);
      const builds = Math.max(0, current.builds + Math.floor(patch.builds ?? 0));
      const downloads = Math.max(0, current.downloads + Math.floor(patch.downloads ?? 0));
      const estimatedCostUsd =
        Math.round(Math.max(0, current.estimatedCostUsd + (patch.estimatedCostUsd ?? 0)) * 100) / 100;
      if (!builds && !downloads && !estimatedCostUsd) return;
      writeJsonAtomic(this.paths().usagePath, {
        builds,
        estimatedCostUsd,
        downloads,
        updatedAt: Date.now(),
      });
    } catch (err) {
      this.deps.logger.warn(`usage counters not written: ${String(err)}`);
    }
  }

  /**
   * Copy, verify, then remember the new root. The app must restart to switch,
   * because the database and log file are already open on the old path.
   */
  moveRoot(target: string): {
    ok: boolean;
    error?: string;
    restartRequired?: boolean;
    copiedBytes?: number;
    copiedFiles?: number;
    verified?: boolean;
  } {
    const check = validateRootPath(target);
    if (!check.ok || !check.path) return { ok: false, error: check.error };
    const paths = this.paths();
    if (path.resolve(check.path) === path.resolve(paths.dataRoot)) {
      return { ok: false, error: 'That is already the data folder.' };
    }
    const result = moveDataRoot({
      from: paths.dataRoot,
      to: check.path,
      skip: [paths.bootstrapPath],
    });
    if (!result.ok) return { ok: false, error: result.error, copiedBytes: result.copiedBytes, copiedFiles: result.copiedFiles };
    this.deps.rememberRoot(check.path);
    this.deps.logger.info('data folder moved', {
      from: paths.dataRoot,
      to: check.path,
      files: result.copiedFiles,
    });
    return {
      ok: true,
      restartRequired: true,
      copiedBytes: result.copiedBytes,
      copiedFiles: result.copiedFiles,
      verified: result.verified,
    };
  }

  /** First-run answer. A null root means "keep the default". */
  completeFirstRun(root: string | null): { ok: boolean; dataRoot?: string; error?: string } {
    if (root === null) {
      this.deps.rememberRoot(this.paths().dataRoot);
      return { ok: true, dataRoot: this.paths().dataRoot };
    }
    const check = validateRootPath(root);
    if (!check.ok || !check.path) return { ok: false, error: check.error };
    const paths = this.paths();
    if (path.resolve(check.path) !== path.resolve(paths.dataRoot)) {
      const result = moveDataRoot({ from: paths.dataRoot, to: check.path, skip: [paths.bootstrapPath] });
      if (!result.ok) return { ok: false, error: result.error };
      this.deps.logger.info('first-run data moved', { from: paths.dataRoot, to: check.path, files: result.copiedFiles });
    }
    this.deps.rememberRoot(check.path);
    return { ok: true, dataRoot: check.path };
  }
}

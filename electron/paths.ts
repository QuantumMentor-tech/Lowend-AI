// Thin Electron adapter over src/core/paths/layout. All the path knowledge lives
// in the core service; this file only supplies the Electron-specific inputs
// (app folder, LOCALAPPDATA, userData bootstrap folder) and keeps the old
// `resolvePaths` entry point working for tests and older call sites.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  BOOTSTRAP_FILE,
  PORTABLE_FLAG,
  defaultDataRoot,
  readJson,
  resolveLayout,
  saveDataRoot,
  validateRootPath,
  type DataRootSource,
  type ResolvedLayout,
} from '../src/core/paths/layout';
import type { DataPaths } from '../src/shared/types';

export interface AppPaths extends DataPaths {
  /** Where the bootstrap pointer lives; outside the data root. */
  bootstrapPath: string;
  /** Default root used when nothing was chosen. */
  defaultRoot: string;
  /** True when the portable flag file was found. */
  portable: boolean;
  /** Which rule picked the data root; an override skips the first-run question. */
  source: DataRootSource;
  /** Folders that could not be created. */
  issues: string[];
  /** Default folder for finished videos (under the user's Videos folder). */
  defaultOutputDir: string;
}

export interface ResolvePathsOptions {
  appRoot: string;
  defaultRoot: string;
  bootstrapDir: string;
  portableFlagPath: string;
  envRoot?: string;
  /** Default folder for finished videos; the caller passes the OS Videos path. */
  defaultOutputDir?: string;
}

function toAppPaths(resolved: ResolvedLayout, defaultOutputDir: string): AppPaths {
  return {
    ...resolved.paths,
    bootstrapPath: resolved.bootstrapPath,
    defaultRoot: resolved.defaultRoot,
    portable: resolved.portable,
    source: resolved.source,
    issues: resolved.issues,
    defaultOutputDir,
  };
}

/** Resolve the full layout from explicit inputs. */
export function resolveAppPaths(options: ResolvePathsOptions): AppPaths {
  return toAppPaths(resolveLayout(options), options.defaultOutputDir ?? options.defaultRoot);
}

/** The bootstrap pointer file inside Electron's userData folder. */
export function bootstrapPathFor(userDataDir: string): string {
  return path.join(userDataDir, BOOTSTRAP_FILE);
}

export function portableFlagFor(appRoot: string): string {
  return path.join(appRoot, PORTABLE_FLAG);
}

export function localDefaultRoot(): string {
  return defaultDataRoot(process.env.LOCALAPPDATA, os.homedir());
}

export function rememberDataRoot(bootstrapPath: string, dataRoot: string): void {
  saveDataRoot(bootstrapPath, dataRoot);
}

export function checkDataRoot(raw: string) {
  return validateRootPath(raw);
}

export function hasSavedDataRoot(bootstrapPath: string): boolean {
  const saved = readJson<{ dataRoot?: string }>(bootstrapPath);
  return Boolean(saved && typeof saved.dataRoot === 'string' && saved.dataRoot.trim());
}

/**
 * Back-compat shim for the old signature. `userData` used to be the data root;
 * now it only holds the bootstrap pointer, so a legacy tree is treated as the
 * saved root when no pointer exists yet.
 */
export function resolvePaths(userData: string, outputDir: string, migrateLegacy = true): AppPaths {
  const appRoot = path.resolve(userData, '..');
  const bootstrapDir = userData;
  const bootstrapPath = bootstrapPathFor(bootstrapDir);
  if (migrateLegacy && !fs.existsSync(bootstrapPath)) {
    const legacyData = path.join(userData, 'data');
    if (fs.existsSync(legacyData)) saveDataRoot(bootstrapPath, userData);
  }
  void outputDir;
  return resolveAppPaths({
    appRoot,
    defaultRoot: userData,
    bootstrapDir,
    portableFlagPath: portableFlagFor(appRoot),
    defaultOutputDir: outputDir,
  });
}

import fs from 'node:fs';
import path from 'node:path';

export interface AppPaths {
  userData: string;
  dataDir: string;
  dbPath: string;
  settingsPath: string;
  secretsPath: string;
  logsPath: string;
  defaultOutputDir: string;
  cacheDir: string;
  modelsDir: string;
  toolsDir: string;
  enginesDir: string;
  projectsDir: string;
  runtimeDir: string;
  legacyPaths: {
    dbPath: string;
    settingsPath: string;
    secretsPath: string;
  };
}

const LEGACY_NAMES = {
  db: 'lowend.db',
  settings: 'settings.json',
  secrets: 'secrets.json',
} as const;

function moveIfExists(from: string, to: string): boolean {
  if (from === to || !fs.existsSync(from)) return false;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  if (fs.existsSync(to)) return false;
  fs.renameSync(from, to);
  return true;
}

/**
 * Resolve the documented on-disk layout under Electron's userData folder and
 * move files written by older builds into it. Nothing is ever stored beside
 * the installed program files.
 */
export function resolvePaths(userData: string, outputDir: string, migrateLegacy = true): AppPaths {
  const dataDir = path.join(userData, 'data');
  const legacyPaths = {
    dbPath: path.join(userData, LEGACY_NAMES.db),
    settingsPath: path.join(userData, LEGACY_NAMES.settings),
    secretsPath: path.join(userData, LEGACY_NAMES.secrets),
  };
  const paths: AppPaths = {
    userData,
    dataDir,
    dbPath: path.join(dataDir, LEGACY_NAMES.db),
    settingsPath: path.join(dataDir, LEGACY_NAMES.settings),
    secretsPath: path.join(dataDir, LEGACY_NAMES.secrets),
    logsPath: path.join(userData, 'logs', 'app.log'),
    defaultOutputDir: outputDir,
    cacheDir: path.join(userData, 'cache'),
    modelsDir: path.join(userData, 'models'),
    toolsDir: path.join(userData, 'tools'),
    enginesDir: path.join(userData, 'engines'),
    projectsDir: path.join(userData, 'projects'),
    runtimeDir: path.join(userData, 'runtime'),
    legacyPaths,
  };
  for (const dir of [
    dataDir,
    path.dirname(paths.logsPath),
    paths.cacheDir,
    paths.modelsDir,
    paths.toolsDir,
    paths.enginesDir,
    paths.projectsDir,
    paths.runtimeDir,
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (migrateLegacy) {
    moveIfExists(legacyPaths.dbPath, paths.dbPath);
    moveIfExists(legacyPaths.settingsPath, paths.settingsPath);
    moveIfExists(legacyPaths.secretsPath, paths.secretsPath);
  }
  return paths;
}

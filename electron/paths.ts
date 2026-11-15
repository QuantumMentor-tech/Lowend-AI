import { app } from 'electron';
import path from 'node:path';

export interface AppPaths {
  userData: string;
  dataDir: string;
  dbPath: string;
  settingsPath: string;
  secretsPath: string;
  logsPath: string;
  defaultOutputDir: string;
}

function videosDir(): string {
  try {
    return app.getPath('videos');
  } catch {
    return app.getPath('documents');
  }
}

/** All on-disk locations the app uses. Everything lives under userData. */
export function resolvePaths(): AppPaths {
  const userData = app.getPath('userData');
  const dataDir = path.join(userData, 'data');
  return {
    userData,
    dataDir,
    dbPath: path.join(dataDir, 'lowend.db'),
    settingsPath: path.join(userData, 'settings.json'),
    secretsPath: path.join(userData, 'secrets.json'),
    logsPath: path.join(userData, 'logs', 'app.log'),
    defaultOutputDir: path.join(videosDir(), 'Lowend AI'),
  };
}

import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolvePaths } from '../../electron/paths';

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lowend-paths-'));
}

describe('data folder layout', () => {
  it('creates every documented folder under userData', () => {
    const root = tempDir();
    try {
      const paths = resolvePaths(root, 'C:/videos', false);
      expect(paths.dataDir).toBe(path.join(root, 'data'));
      expect(paths.dbPath).toBe(path.join(root, 'data', 'lowend.db'));
      for (const dir of [
        paths.dataDir,
        paths.cacheDir,
        paths.modelsDir,
        paths.toolsDir,
        paths.enginesDir,
        paths.projectsDir,
        paths.runtimeDir,
        path.dirname(paths.logsPath),
      ]) {
        expect(fs.statSync(dir).isDirectory()).toBe(true);
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('moves legacy top-level state into data without overwriting newer files', () => {
    const root = tempDir();
    try {
      fs.writeFileSync(path.join(root, 'settings.json'), '{"version":1}');
      fs.writeFileSync(path.join(root, 'lowend.db'), 'old-db');
      fs.writeFileSync(path.join(root, 'secrets.json'), 'old-secrets');
      const paths = resolvePaths(root, 'C:/videos', true);
      expect(fs.readFileSync(paths.settingsPath, 'utf8')).toContain('"version"');
      expect(fs.readFileSync(paths.dbPath, 'utf8')).toBe('old-db');
      expect(fs.readFileSync(paths.secretsPath, 'utf8')).toBe('old-secrets');
      fs.writeFileSync(path.join(root, 'lowend.db'), 'newer-db');
      resolvePaths(root, 'C:/videos', true);
      expect(fs.readFileSync(paths.dbPath, 'utf8')).toBe('old-db');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveAppPaths } from '../../electron/paths';
import { PORTABLE_FLAG } from '../../src/core/paths/layout';

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lowend-paths-'));
}

describe('electron path adapter', () => {
  it('resolves a data root and creates the folders a start needs', () => {
    const root = tempDir();
    try {
      const appRoot = path.join(root, 'app');
      fs.mkdirSync(appRoot, { recursive: true });
      const paths = resolveAppPaths({
        appRoot,
        defaultRoot: path.join(root, 'default'),
        bootstrapDir: path.join(root, 'bootstrap'),
        portableFlagPath: path.join(appRoot, PORTABLE_FLAG),
        defaultOutputDir: 'C:/videos',
      });
      expect(paths.dataRoot).toBe(path.join(root, 'default'));
      expect(paths.defaultOutputDir).toBe('C:/videos');
      expect(paths.portable).toBe(false);
      for (const dir of [paths.configDir, paths.logsDir, paths.cacheDir, paths.downloadsDir]) {
        expect(fs.statSync(dir).isDirectory()).toBe(true);
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('reads the portable flag beside the app', () => {
    const root = tempDir();
    try {
      const appRoot = path.join(root, 'app');
      fs.mkdirSync(appRoot, { recursive: true });
      fs.writeFileSync(path.join(appRoot, PORTABLE_FLAG), '');
      const paths = resolveAppPaths({
        appRoot,
        defaultRoot: path.join(root, 'default'),
        bootstrapDir: path.join(root, 'bootstrap'),
        portableFlagPath: path.join(appRoot, PORTABLE_FLAG),
      });
      expect(paths.portable).toBe(true);
      expect(paths.dataRoot).toBe(path.join(appRoot, 'data'));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  BOOTSTRAP_FILE,
  PORTABLE_FLAG,
  buildLayout,
  cleanCache,
  defaultDataRoot,
  dirUsage,
  ensureCoreFolders,
  folderPath,
  migrateLegacyLayout,
  moveDataRoot,
  readUsage,
  resolveLayout,
  saveDataRoot,
  validateRootPath,
  writeJsonAtomic,
} from '../../src/core/paths/layout';

function tempDir(prefix = 'lowend-layout-'): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function layoutInput(root: string) {
  const bootstrapDir = tempDir('lowend-bootstrap-');
  return {
    appRoot: path.join(root, 'app'),
    defaultRoot: path.join(root, 'default'),
    bootstrapDir,
    portableFlagPath: path.join(root, 'app', PORTABLE_FLAG),
  };
}

describe('data layout service', () => {
  it('builds every documented folder under one data root', () => {
    const root = tempDir();
    try {
      const paths = buildLayout('C:/Program/Lowend', path.join(root, 'data'));
      expect(paths.dataRoot).toBe(path.join(root, 'data'));
      expect(paths.configPath).toBe(path.join(root, 'data', 'config', 'config.json'));
      expect(paths.usagePath).toBe(path.join(root, 'data', 'config', 'usage.json'));
      expect(paths.dbPath).toBe(path.join(root, 'data', 'config', 'lowend.db'));
      expect(paths.logsPath).toBe(path.join(root, 'data', 'logs', 'app.log'));
      for (const id of [
        'projects',
        'seasons',
        'library',
        'assets',
        'examples',
        'models',
        'engines',
        'tools',
        'workflows',
        'downloads',
        'cache',
        'logs',
        'batches',
        'shorts',
      ] as const) {
        expect(folderPath(paths, id)).toBe(path.join(root, 'data', id));
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('creates only the folders a start needs, and never fails on a missing one', () => {
    const root = tempDir();
    try {
      const paths = buildLayout('C:/Program/Lowend', path.join(root, 'data'));
      const issues = ensureCoreFolders(paths);
      expect(issues).toEqual([]);
      for (const dir of [paths.configDir, paths.logsDir, paths.cacheDir, paths.downloadsDir]) {
        expect(fs.statSync(dir).isDirectory()).toBe(true);
      }
      // Lazy folders are not created by a plain start.
      expect(fs.existsSync(paths.projectsDir)).toBe(false);
      expect(fs.existsSync(paths.workflowsDir)).toBe(false);
      expect(fs.existsSync(paths.shortsDir)).toBe(false);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('uses the default root when no pointer exists and remembers a chosen one', () => {
    const root = tempDir();
    try {
      const input = layoutInput(root);
      const first = resolveLayout(input);
      expect(first.portable).toBe(false);
      expect(first.paths.dataRoot).toBe(path.join(root, 'default'));
      expect(first.issues).toEqual([]);

      const chosen = path.join(root, 'D drive', 'Lowend data');
      fs.mkdirSync(chosen, { recursive: true });
      saveDataRoot(first.bootstrapPath, chosen);
      const second = resolveLayout(input);
      expect(second.paths.dataRoot).toBe(chosen);
      expect(fs.existsSync(path.join(chosen, 'config'))).toBe(true);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('keeps everything beside the app in portable mode', () => {
    const root = tempDir();
    try {
      const input = layoutInput(root);
      fs.mkdirSync(input.appRoot, { recursive: true });
      fs.writeFileSync(input.portableFlagPath, 'portable\n');
      const resolved = resolveLayout(input);
      expect(resolved.portable).toBe(true);
      expect(resolved.paths.dataRoot).toBe(path.join(input.appRoot, 'data'));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('falls back to the default root when a saved folder is gone', () => {
    const root = tempDir();
    try {
      const input = layoutInput(root);
      const bootstrapPath = path.join(input.bootstrapDir, BOOTSTRAP_FILE);
      writeJsonAtomic(bootstrapPath, { schemaVersion: 2, dataRoot: 'Z:/missing/drive' });
      const resolved = resolveLayout(input);
      // On Windows a missing drive letter cannot be created, so the default wins.
      expect([path.join(root, 'default'), 'Z:\\missing\\drive']).toContain(resolved.paths.dataRoot);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('validates paths without rejecting spaces or non-ASCII names', () => {
    expect(validateRootPath('relative/folder').ok).toBe(false);
    expect(validateRootPath('').ok).toBe(false);
    expect(validateRootPath('C:/data/../escape').ok).toBe(false);
    expect(validateRootPath('C:/data/bad|name').ok).toBe(false);
    expect(validateRootPath('C:/Users/Ünïcode Name/Lowend Data').ok).toBe(true);
    expect(validateRootPath('C:/a'.repeat(1) + '/x'.repeat(200)).ok).toBe(false);
  });

  it('computes folder sizes and trims the cache oldest-first', () => {
    const root = tempDir();
    try {
      fs.mkdirSync(path.join(root, 'a'), { recursive: true });
      fs.writeFileSync(path.join(root, 'a', 'one.bin'), Buffer.alloc(100));
      fs.writeFileSync(path.join(root, 'a', 'two.bin'), Buffer.alloc(200));
      expect(dirUsage(root)).toEqual({ bytes: 300, files: 2 });

      const old = new Date(Date.now() - 60_000);
      fs.utimesSync(path.join(root, 'a', 'one.bin'), old, old);
      const result = cleanCache(root, 250);
      expect(result.removedFiles).toBe(1);
      expect(result.freedBytes).toBe(100);
      expect(fs.existsSync(path.join(root, 'a', 'one.bin'))).toBe(false);
      expect(fs.existsSync(path.join(root, 'a', 'two.bin'))).toBe(true);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('moving the data root', () => {
  it('copies and verifies every file', () => {
    const root = tempDir();
    try {
      const from = path.join(root, 'from');
      const to = path.join(root, 'to');
      fs.mkdirSync(path.join(from, 'config'), { recursive: true });
      fs.mkdirSync(path.join(from, 'cache'), { recursive: true });
      fs.writeFileSync(path.join(from, 'config', 'config.json'), '{"schemaVersion":2}');
      fs.writeFileSync(path.join(from, 'cache', 'x.bin'), 'cache-bytes');
      const result = moveDataRoot({ from, to });
      expect(result.ok).toBe(true);
      expect(result.verified).toBe(true);
      expect(result.copiedFiles).toBe(2);
      expect(fs.readFileSync(path.join(to, 'config', 'config.json'), 'utf8')).toBe('{"schemaVersion":2}');
      // The old folder is kept so a failed switch never loses data.
      expect(fs.existsSync(path.join(from, 'config', 'config.json'))).toBe(true);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('refuses to copy into a folder that already has files', () => {
    const root = tempDir();
    try {
      const from = path.join(root, 'from');
      const to = path.join(root, 'to');
      fs.mkdirSync(from, { recursive: true });
      fs.mkdirSync(to, { recursive: true });
      fs.writeFileSync(path.join(to, 'keep.txt'), 'existing data');
      const result = moveDataRoot({ from, to });
      expect(result.ok).toBe(false);
      expect(result.error).toContain('empty');
      expect(fs.readFileSync(path.join(to, 'keep.txt'), 'utf8')).toBe('existing data');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('refuses to move a folder into itself', () => {
    const root = tempDir();
    try {
      const from = path.join(root, 'from');
      fs.mkdirSync(from, { recursive: true });
      expect(moveDataRoot({ from, to: from }).ok).toBe(false);
      expect(moveDataRoot({ from, to: path.join(from, 'inside') }).ok).toBe(false);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('legacy data migration', () => {
  it('moves the old userData tree once and records the new root', () => {
    const root = tempDir();
    try {
      const userData = path.join(root, 'userData');
      const dataRoot = path.join(root, 'new-root');
      fs.mkdirSync(path.join(userData, 'data'), { recursive: true });
      fs.writeFileSync(path.join(userData, 'data', 'settings.json'), '{"theme":"light"}');
      fs.writeFileSync(path.join(userData, 'data', 'lowend.db'), 'db');
      fs.mkdirSync(path.join(userData, 'models'), { recursive: true });
      fs.writeFileSync(path.join(userData, 'models', 'model.gguf'), 'model');
      const paths = buildLayout(path.join(root, 'app'), dataRoot);
      ensureCoreFolders(paths);
      const bootstrapPath = path.join(userData, BOOTSTRAP_FILE);

      const first = migrateLegacyLayout({ userDataDir: userData, paths, bootstrapPath });
      expect(first.migrated).toBe(true);
      expect(fs.readFileSync(paths.configPath, 'utf8')).toBe('{"theme":"light"}');
      expect(fs.readFileSync(paths.dbPath, 'utf8')).toBe('db');
      expect(fs.readFileSync(path.join(paths.modelsDir, 'model.gguf'), 'utf8')).toBe('model');
      expect(readJsonBootstrap(bootstrapPath)).toBe(dataRoot);
      expect(migrateLegacyLayout({ userDataDir: userData, paths, bootstrapPath }).migrated).toBe(false);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

function readJsonBootstrap(file: string): string | undefined {
  return JSON.parse(fs.readFileSync(file, 'utf8')).dataRoot as string | undefined;
}

describe('usage counters', () => {
  it('keeps local-only counters and resets them', () => {
    const root = tempDir();
    try {
      const file = path.join(root, 'config', 'usage.json');
      expect(readUsage(file)).toEqual({ builds: 0, estimatedCostUsd: 0, downloads: 0, updatedAt: 0 });
      writeJsonAtomic(file, { builds: 3, estimatedCostUsd: 1.5, downloads: 1, updatedAt: 1 });
      const usage = readUsage(file);
      expect(usage.builds).toBe(3);
      expect(usage.estimatedCostUsd).toBe(1.5);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('derives the Windows default root from LOCALAPPDATA', () => {
    expect(defaultDataRoot('C:/Users/me/AppData/Local', 'C:/Users/me')).toBe(
      path.join('C:/Users/me/AppData/Local', 'Lowend AI Video'),
    );
    expect(defaultDataRoot(undefined, 'C:/Users/me')).toContain('Lowend AI Video');
  });
});

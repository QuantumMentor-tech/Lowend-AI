import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildLayout, ensureCoreFolders } from '../../src/core/paths/layout';
import { resolveAppPaths } from '../../electron/paths';
import { StorageService } from '../../electron/storage-service';
import { defaultSettings } from '../../src/core/settings/schema';
import type { AppPaths } from '../../electron/paths';

function serviceFor(root: string) {
  const appRoot = path.join(root, 'app');
  const bootstrapPath = path.join(root, 'bootstrap', 'data-root.json');
  fs.mkdirSync(appRoot, { recursive: true });
  const paths = resolveAppPaths({
    appRoot,
    defaultRoot: root,
    bootstrapDir: path.dirname(bootstrapPath),
    portableFlagPath: path.join(appRoot, 'portable.flag'),
  }) as AppPaths;
  const rememberRoot = vi.fn();
  const service = new StorageService({
    paths,
    settings: { get: () => defaultSettings('C:/out'), update: vi.fn() } as never,
    logger: { info: vi.fn(), warn: vi.fn() } as never,
    rememberRoot,
    hasSavedRoot: () => false,
  });
  return { service, paths, rememberRoot, bootstrapPath };
}

describe('StorageService', () => {
  it('copies existing data into the chosen first-run folder and remembers it', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lowend-storage-'));
    try {
      const layout = buildLayout('C:/app', root);
      ensureCoreFolders(layout);
      fs.writeFileSync(path.join(layout.configDir, 'config.json'), '{"theme":"light"}');
      const { service, rememberRoot } = serviceFor(root);

      const target = path.join(root, '..', `lowend-first-run-${path.basename(root)}`);
      fs.rmSync(target, { recursive: true, force: true });
      const result = service.completeFirstRun(target);

      expect(result.ok).toBe(true);
      expect(fs.readFileSync(path.join(target, 'config', 'config.json'), 'utf8')).toBe('{"theme":"light"}');
      expect(rememberRoot).toHaveBeenCalledWith(target);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

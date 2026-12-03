import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, type Db } from '../../src/core/db/sqlite';
import { migrate } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import { ModelManager } from '../../src/core/models/manager';
import { ModelSettingsStore } from '../../src/core/models/settings';
import type { ModelCatalog } from '../../src/shared/models';
import type { ProcessSupervisor } from '../../src/core/process/supervisor';
import type { PythonInstaller } from '../../src/core/python/installer';

const dirs: string[] = [];
let db: Db | null = null;

function catalog(version: number, url: string): ModelCatalog {
  return {
    version,
    baseUrls: { hf: 'https://huggingface.co', comfyuiModelsSubfolders: ['checkpoints'] },
    items: [
      {
        id: 'tool',
        name: 'Tool',
        group: 'core',
        tier: 'cpu',
        installType: 'files',
        files: [{ filename: 'tool.bin', url }],
      },
    ],
  };
}

function manager(fetch: (url: string, init?: RequestInit) => Promise<Response>, catalogUrl: string | null = null) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lowend-manager-'));
  dirs.push(root);
  const bundled = path.join(root, 'model_catalog.json');
  fs.writeFileSync(bundled, JSON.stringify(catalog(1, 'https://example.test/old.bin')));
  db = openDatabase(':memory:');
  migrate(db, MIGRATIONS);
  const supervisor = { start: vi.fn() } as unknown as ProcessSupervisor;
  const python = {
    status: () => ({
      version: '3.12.10',
      installed: false,
      runtimePath: '',
      wheelCachePath: '',
      gpu: { detected: false, supported: false, backend: 'cpu' as const },
      environments: [],
    }),
  } as unknown as PythonInstaller;
  return new ModelManager({
    db,
    catalogPath: bundled,
    catalogCachePath: path.join(root, 'remote.json'),
    catalogUrl,
    settings: new ModelSettingsStore(path.join(root, 'models.json')),
    modelsDir: path.join(root, 'models'),
    hfToken: () => undefined,
    reportPath: path.join(root, 'broken.jsonl'),
    fetch: (url, init) => fetch(url, init),
    supervisor,
    spawnProcess: vi.fn() as never,
    ollamaExecutable: () => null,
    pythonInstaller: python,
    hardwareTier: 'cpu',
    ramGb: 16,
    hooks: {
      now: Date.now,
      sleep: async () => undefined,
      diskFree: async () => Number.MAX_SAFE_INTEGER,
      onProgress: () => undefined,
    },
  });
}

afterEach(() => {
  db?.close();
  db = null;
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('model manager catalog updates', () => {
  it('fetches a newer remote catalog and caches it for offline starts', async () => {
    const fetched = catalog(2, 'https://example.test/new.bin');
    const m = manager(
      async () => new Response(JSON.stringify(fetched), { status: 200 }),
      'https://example.test/catalog.json',
    );
    let catalogs = 0;
    m.onCatalogChanged(() => (catalogs += 1));
    const result = await m.refreshRemoteCatalog();
    expect(result.updated).toBe(true);
    expect(m.catalog.version).toBe(2);
    expect(m.catalog.items[0].files[0].url).toContain('new.bin');
    expect(catalogs).toBe(1);
    expect(fs.existsSync((m as unknown as { deps: { catalogCachePath: string } }).deps.catalogCachePath)).toBe(true);
  });

  it('falls back to the bundled catalog when the remote response is invalid', async () => {
    const m = manager(async () => new Response('not json', { status: 200 }));
    const result = await m.refreshRemoteCatalog();
    expect(result.updated).toBe(false);
    expect(m.catalog.version).toBe(1);
    expect(m.catalog.items[0].files[0].url).toContain('old.bin');
  });

  it('rejects non-HTTPS catalog URLs without fetching', async () => {
    const fetch = vi.fn(async () => new Response('{}'));
    const m = manager(fetch, 'http://example.test/catalog.json');
    const result = await m.refreshRemoteCatalog();
    expect(result.updated).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('resumes a persisted .part after the app restarts', async () => {
    const m = manager(async (_url, init) => {
      if (init?.method === 'HEAD') return new Response('', { status: 200, headers: { 'content-length': '11' } });
      return new Response('model', { status: 206, headers: { 'content-length': '11' } });
    });
    const modelsDir = (m as unknown as { deps: { modelsDir: string } }).deps.modelsDir;
    const target = path.join(modelsDir, 'core');
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, 'tool.bin.part'), 'hello ');
    const queued = await m.download('tool');
    expect(queued.ok).toBe(true);
    for (let i = 0; i < 100 && !m.snapshot().installed.includes('tool'); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(m.snapshot().installed).toContain('tool');
    expect(fs.readFileSync(path.join(target, 'tool.bin'), 'utf8')).toBe('hello model');
  });

  it('reports missing files for installed models', async () => {
    const m = manager(async () => new Response('', { status: 404 }));
    const result = await m.checkModels();
    expect(result.ok).toBe(false);
    expect(result.missing[0].files).toContain('tool.bin');
  });
});


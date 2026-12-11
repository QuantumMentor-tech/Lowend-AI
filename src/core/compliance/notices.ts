import fs from 'node:fs';
import path from 'node:path';

export interface NoticeEntry {
  category: 'library' | 'model' | 'bundled_asset';
  name: string;
  version?: string;
  license: string;
  source: string;
}

const BUNDLED_ASSETS: readonly NoticeEntry[] = [
  {
    category: 'bundled_asset',
    name: '7-Zip Console (7za.exe)',
    license: 'LGPL-2.1+ with unRAR restriction',
    source: 'resources/tools/7zip/LICENSE-7ZIP.txt',
  },
  {
    category: 'bundled_asset',
    name: 'get-pip.py',
    license: 'MIT',
    source: 'resources/python/get-pip.py (PyPA)',
  },
  {
    category: 'bundled_asset',
    name: 'ComfyUI Starter Workflows',
    license: 'MIT',
    source: 'workflows/',
  },
];

export function collectNoticeEntries(appRoot: string): NoticeEntry[] {
  const entries: NoticeEntry[] = [];

  // 1. Scan package-lock.json (root dependencies) or package.json
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(appRoot, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const lockPath = path.join(appRoot, 'package-lock.json');
    const lock = fs.existsSync(lockPath)
      ? (JSON.parse(fs.readFileSync(lockPath, 'utf8')) as {
          packages?: Record<string, { version?: string; license?: string; resolved?: string }>;
        })
      : null;

    const allDeps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
    for (const [name, ver] of Object.entries(allDeps)) {
      const lockEntry = lock?.packages?.[`node_modules/${name}`];
      entries.push({
        category: 'library',
        name,
        version: lockEntry?.version ?? ver,
        license: lockEntry?.license ?? 'See node_modules package.json',
        source: lockEntry?.resolved ?? `https://www.npmjs.com/package/${name}`,
      });
    }
  } catch {
    /* ignore */
  }

  // 2. Scan model_catalog_v2.json
  try {
    const catalogPath = path.join(appRoot, 'resources', 'model_catalog_v2.json');
    if (fs.existsSync(catalogPath)) {
      const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as {
        items?: { id: string; name: string; license?: string; source?: string }[];
      };
      for (const item of catalog.items ?? []) {
        entries.push({
          category: 'model',
          name: item.name || item.id,
          license: item.license || 'See model source page',
          source: item.source || item.id,
        });
      }
    }
  } catch {
    /* ignore */
  }

  // 3. Bundled assets
  entries.push(...BUNDLED_ASSETS);
  return entries;
}

export function formatThirdPartyNotices(entries: readonly NoticeEntry[]): string {
  const lines: string[] = [
    'LOWEND AI VIDEO — THIRD-PARTY NOTICES',
    '======================================',
    '',
    'This file lists third-party libraries, AI models/engines, and bundled assets',
    'used or referenced by Lowend AI Video, along with their licences and sources.',
    '',
  ];

  for (const cat of ['library', 'model', 'bundled_asset'] as const) {
    const group = entries.filter((e) => e.category === cat);
    const heading =
      cat === 'library'
        ? '1. Software Libraries'
        : cat === 'model'
          ? '2. Model Catalog & Engines'
          : '3. Bundled Assets';
    lines.push(heading);
    lines.push('-'.repeat(heading.length));
    for (const item of group) {
      lines.push(
        `- ${item.name}${item.version ? ` (${item.version})` : ''} | Licence: ${item.license} | Source: ${item.source}`,
      );
    }
    lines.push('');
  }

  return lines.join('\n');
}

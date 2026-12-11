#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const lockPath = path.join(root, 'package-lock.json');
const lock = fs.existsSync(lockPath) ? JSON.parse(fs.readFileSync(lockPath, 'utf8')) : { packages: {} };
const catalogPath = path.join(root, 'resources', 'model_catalog_v2.json');
const catalog = fs.existsSync(catalogPath) ? JSON.parse(fs.readFileSync(catalogPath, 'utf8')) : { items: [] };

const lines = [
  'LOWEND AI VIDEO — THIRD-PARTY NOTICES',
  '======================================',
  '',
  'Generated from package.json, package-lock.json, and resources/model_catalog_v2.json.',
  '',
  '1. Software Libraries',
  '---------------------',
];

for (const [name, ver] of Object.entries({ ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) })) {
  const entry = lock.packages?.[`node_modules/${name}`];
  lines.push(
    `- ${name} (${entry?.version || ver}) | Licence: ${entry?.license || 'See package.json'} | Source: ${entry?.resolved || `https://www.npmjs.com/package/${name}`}`,
  );
}

lines.push('', '2. Model Catalog & Engines', '--------------------------');
for (const item of catalog.items || []) {
  lines.push(
    `- ${item.name || item.id} | Licence: ${item.license || 'See source'} | Source: ${item.source || item.id}`,
  );
}

lines.push(
  '',
  '3. Bundled Assets',
  '-----------------',
  '- 7-Zip Console (7za.exe) | Licence: LGPL-2.1+ with unRAR restriction | Source: resources/tools/7zip/LICENSE-7ZIP.txt',
  '- get-pip.py | Licence: MIT | Source: resources/python/get-pip.py (PyPA)',
  '- ComfyUI Starter Workflows | Licence: MIT | Source: workflows/',
  '',
);

const outPath = path.join(root, 'resources', 'THIRD_PARTY_NOTICES.txt');
fs.writeFileSync(outPath, lines.join('\n'), 'utf8');
console.info(`Wrote ${outPath} (${lines.length} lines).`);

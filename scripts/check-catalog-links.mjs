import fs from 'node:fs';
import path from 'node:path';

// Standalone Node script for CI weekly link checking (HEAD requests for every catalog URL).
const appRoot = process.cwd();
const candidates = [
  'resources/model_catalog_v2.json',
  'resources/model_catalog.json',
  'resources/catalog.json',
  'resources/video_model_capabilities.json',
];

const entries = [];
const seen = new Set();
for (const rel of candidates) {
  const full = path.join(appRoot, rel);
  if (!fs.existsSync(full)) continue;
  const parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
  const list = Array.isArray(parsed.items) ? parsed.items : Array.isArray(parsed.models) ? parsed.models : [];
  for (const item of list) {
    const id = String(item.id ?? item.name ?? 'unknown');
    const urls = [item.url, item.sourceUrl, item.homepage, ...(item.sources ?? []), ...(item.files ?? []).map((f) => f?.url)];
    for (const u of urls) {
      if (typeof u === 'string' && /^https?:\/\//i.test(u.trim())) {
        const key = `${id}|${u.trim()}`;
        if (!seen.has(key)) {
          seen.add(key);
          entries.push({ sourceFile: rel, id, url: u.trim() });
        }
      }
    }
  }
}

const broken = [];
let passed = 0;
for (const entry of entries) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    let res = await fetch(entry.url, { method: 'HEAD', redirect: 'follow', signal: controller.signal });
    if (res.status === 405 || res.status === 501) {
      res = await fetch(entry.url, { method: 'GET', headers: { Range: 'bytes=0-0' }, redirect: 'follow', signal: controller.signal });
    }
    if (res.ok || res.status === 206) passed += 1;
    else broken.push({ ...entry, error: `HTTP ${res.status}` });
  } catch (err) {
    broken.push({ ...entry, error: err instanceof Error ? err.message : String(err) });
  } finally {
    clearTimeout(timer);
  }
}

const lines = [
  `## Weekly Catalog Link Check (${new Date().toISOString()})`,
  '',
  `- **Total URLs checked**: ${entries.length}`,
  `- **Passed**: ${passed}`,
  `- **Broken**: ${broken.length}`,
  '',
];
if (broken.length > 0) {
  lines.push('| File | Model ID | URL | Error |', '| --- | --- | --- | --- |');
  for (const b of broken) lines.push(`| ${b.sourceFile} | \`${b.id}\` | ${b.url} | ${b.error} |`);
}
const md = `${lines.join('\n')}\n`;

const outIdx = process.argv.indexOf('--out');
if (outIdx >= 0 && process.argv[outIdx + 1]) {
  const outPath = path.resolve(appRoot, process.argv[outIdx + 1]);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, md, 'utf8');
}
console.info(md);
if (process.argv.includes('--strict') && broken.length > 0) process.exit(1);

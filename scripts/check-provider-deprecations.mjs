import fs from 'node:fs';
import path from 'node:path';

const appRoot = process.cwd();
const capPath = path.join(appRoot, 'resources', 'video_model_capabilities.json');
const cap = fs.existsSync(capPath) ? JSON.parse(fs.readFileSync(capPath, 'utf8')) : { models: [] };

const WATCH_URLS = [
  { provider: 'gemini', url: 'https://ai.google.dev/gemini-api/docs/models' },
  { provider: 'gemini', url: 'https://ai.google.dev/gemini-api/docs/deprecations' },
  { provider: 'openai', url: 'https://platform.openai.com/docs/models' },
  { provider: 'openai', url: 'https://platform.openai.com/docs/deprecations' },
  { provider: 'anthropic', url: 'https://docs.anthropic.com/en/docs/resources/model-deprecations' },
  { provider: 'elevenlabs', url: 'https://elevenlabs.io/docs/models' },
];

const urls = new Set(WATCH_URLS.map((w) => w.url));
for (const m of cap.models ?? []) {
  for (const s of m.sources ?? []) {
    if (typeof s === 'string' && /^https?:\/\//i.test(s)) urls.add(s);
  }
}

const docs = {};
for (const url of urls) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, { redirect: 'follow', signal: controller.signal });
    docs[url] = { ok: res.ok, status: res.status, text: res.ok ? await res.text() : '' };
  } catch (err) {
    docs[url] = { ok: false, status: 0, text: '', error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}

const diffs = [];
for (const model of cap.models ?? []) {
  for (const src of model.sources ?? []) {
    if (!/^https?:\/\//i.test(src)) continue;
    const doc = docs[src];
    if (!doc || !doc.ok) {
      diffs.push(`- **${model.id}** (${model.provider}): doc unreachable (${doc?.status ?? 0}) at ${src}`);
      continue;
    }
    const lower = doc.text.toLowerCase();
    const idx = lower.indexOf(model.id.toLowerCase());
    if (idx >= 0) {
      const slice = lower.slice(Math.max(0, idx - 120), idx + 240);
      if (/\b(deprecated|retired|sunset|discontinued|end-of-life|shutdown)\b/i.test(slice)) {
        diffs.push(`- **${model.id}** (${model.provider}): deprecation/retirement keyword near model ID at ${src}`);
      }
    }
  }
}

const lines = [
  `## Weekly Provider & Capability Diff (${new Date().toISOString()})`,
  '',
  '### Monitored Provider Pages',
  '| Provider | URL | Status |',
  '| --- | --- | --- |',
  ...WATCH_URLS.map((w) => `| ${w.provider} | ${w.url} | ${docs[w.url]?.ok ? 'OK' : `HTTP ${docs[w.url]?.status ?? 0}`} |`),
  '',
  `### Capability Diffs (${diffs.length})`,
  ...(diffs.length > 0 ? diffs : ['No deprecation mentions or unreachable vendor docs detected.']),
  '',
];
const md = lines.join('\n');

const outIdx = process.argv.indexOf('--out');
if (outIdx >= 0 && process.argv[outIdx + 1]) {
  const outPath = path.resolve(appRoot, process.argv[outIdx + 1]);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, md, 'utf8');
}
console.info(md);
if (process.argv.includes('--has-diffs') && diffs.length > 0) process.exit(2);

import fs from 'node:fs';
import path from 'node:path';

export interface CatalogUrlEntry {
  sourceFile: string;
  id: string;
  url: string;
}

export interface LinkCheckResult {
  sourceFile: string;
  id: string;
  url: string;
  ok: boolean;
  status?: number;
  error?: string;
}

export interface LinkCheckSummary {
  checkedAt: string;
  total: number;
  passed: number;
  broken: LinkCheckResult[];
}

function collectStringsFromItem(
  item: Record<string, unknown>,
  sourceFile: string,
  out: CatalogUrlEntry[],
): void {
  const id = String(item.id ?? item.name ?? 'unknown');
  const pushUrl = (u: unknown) => {
    if (typeof u === 'string' && /^https?:\/\//i.test(u.trim())) {
      out.push({ sourceFile, id, url: u.trim() });
    }
  };
  pushUrl(item.url);
  pushUrl(item.sourceUrl);
  pushUrl(item.homepage);
  if (Array.isArray(item.sources)) {
    for (const s of item.sources) pushUrl(s);
  }
  if (Array.isArray(item.files)) {
    for (const f of item.files) {
      if (f && typeof f === 'object') pushUrl((f as Record<string, unknown>).url);
    }
  }
}

export function extractCatalogUrls(appRoot: string): CatalogUrlEntry[] {
  const candidates = [
    'resources/model_catalog_v2.json',
    'resources/model_catalog.json',
    'resources/catalog.json',
    'resources/video_model_capabilities.json',
  ];
  const entries: CatalogUrlEntry[] = [];
  const seen = new Set<string>();

  for (const rel of candidates) {
    const full = path.join(appRoot, rel);
    if (!fs.existsSync(full)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(full, 'utf8')) as Record<string, unknown>;
      const list = Array.isArray(parsed.items)
        ? parsed.items
        : Array.isArray(parsed.models)
          ? parsed.models
          : [];
      for (const raw of list) {
        if (raw && typeof raw === 'object') {
          const before = entries.length;
          collectStringsFromItem(raw as Record<string, unknown>, rel, entries);
          for (let i = entries.length - 1; i >= before; i -= 1) {
            const key = `${entries[i].id}|${entries[i].url}`;
            if (seen.has(key)) entries.splice(i, 1);
            else seen.add(key);
          }
        }
      }
    } catch {
      /* ignore malformed file */
    }
  }
  return entries;
}

export async function checkCatalogLinks(
  entries: readonly CatalogUrlEntry[],
  opts: { fetchFn?: typeof fetch; timeoutMs?: number } = {},
): Promise<LinkCheckSummary> {
  const fetchImpl = opts.fetchFn ?? globalThis.fetch;
  const timeoutMs = opts.timeoutMs ?? 8000;
  const broken: LinkCheckResult[] = [];
  let passed = 0;

  for (const entry of entries) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let res = await fetchImpl(entry.url, {
        method: 'HEAD',
        redirect: 'follow',
        signal: controller.signal,
      });
      if (res.status === 405 || res.status === 501) {
        res = await fetchImpl(entry.url, {
          method: 'GET',
          headers: { Range: 'bytes=0-0' },
          redirect: 'follow',
          signal: controller.signal,
        });
      }
      if (res.ok || res.status === 206) {
        passed += 1;
      } else {
        broken.push({ ...entry, ok: false, status: res.status, error: `HTTP ${res.status}` });
      }
    } catch (err) {
      broken.push({
        ...entry,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    checkedAt: new Date().toISOString(),
    total: entries.length,
    passed,
    broken,
  };
}

export function formatBrokenLinksMarkdown(summary: LinkCheckSummary): string {
  const lines = [
    `## Weekly Catalog Link Check (${summary.checkedAt})`,
    '',
    `- **Total URLs checked**: ${summary.total}`,
    `- **Passed**: ${summary.passed}`,
    `- **Broken**: ${summary.broken.length}`,
    '',
  ];
  if (summary.broken.length > 0) {
    lines.push('| File | Model ID | URL | Error |', '| --- | --- | --- | --- |');
    for (const b of summary.broken) {
      lines.push(`| ${b.sourceFile} | \`${b.id}\` | ${b.url} | ${b.error ?? b.status ?? 'failed'} |`);
    }
  }
  return lines.join('\n') + '\n';
}

import fs from 'node:fs';
import path from 'node:path';

export interface ProviderWatchTarget {
  provider: string;
  modelsUrl: string;
  deprecationsUrl: string;
}

export const PROVIDER_WATCH_TARGETS: readonly ProviderWatchTarget[] = [
  {
    provider: 'gemini',
    modelsUrl: 'https://ai.google.dev/gemini-api/docs/models',
    deprecationsUrl: 'https://ai.google.dev/gemini-api/docs/deprecations',
  },
  {
    provider: 'openai',
    modelsUrl: 'https://platform.openai.com/docs/models',
    deprecationsUrl: 'https://platform.openai.com/docs/deprecations',
  },
  {
    provider: 'anthropic',
    modelsUrl: 'https://docs.anthropic.com/en/docs/about-claude/models/overview',
    deprecationsUrl: 'https://docs.anthropic.com/en/docs/resources/model-deprecations',
  },
  {
    provider: 'elevenlabs',
    modelsUrl: 'https://elevenlabs.io/docs/models',
    deprecationsUrl: 'https://elevenlabs.io/docs/changelog',
  },
];

export interface CapabilityModelEntry {
  id: string;
  provider: string;
  sources?: string[];
  status?: string;
  limits?: {
    minSeconds?: number;
    maxSeconds?: number;
    maxResolution?: string;
    aspects?: string[];
    maxTotalRefs?: number;
  };
}

export interface CapabilityDiffItem {
  modelId: string;
  provider: string;
  kind: 'deprecated_mention' | 'limit_mismatch' | 'doc_unreachable';
  detail: string;
  sourceUrl: string;
}

/**
 * Diffs fetched vendor doc text against resources/video_model_capabilities.json entries
 * to flag retired models or changed duration/resolution limits.
 */
export function diffCapabilitiesAgainstVendorDocs(
  models: readonly CapabilityModelEntry[],
  docsByUrl: Record<string, { ok: boolean; text: string; status?: number }>,
): CapabilityDiffItem[] {
  const diffs: CapabilityDiffItem[] = [];

  for (const model of models) {
    for (const src of model.sources ?? []) {
      if (!/^https?:\/\//i.test(src)) continue;
      const doc = docsByUrl[src];
      if (!doc) continue;
      if (!doc.ok) {
        diffs.push({
          modelId: model.id,
          provider: model.provider,
          kind: 'doc_unreachable',
          detail: `Vendor doc returned HTTP ${doc.status ?? 'error'}`,
          sourceUrl: src,
        });
        continue;
      }

      const lower = doc.text.toLowerCase();
      const idLower = model.id.toLowerCase();
      const idx = lower.indexOf(idLower);
      if (idx >= 0) {
        const windowText = lower.slice(Math.max(0, idx - 120), idx + 240);
        if (/\b(deprecated|retired|sunset|discontinued|end-of-life|shutdown)\b/i.test(windowText)) {
          diffs.push({
            modelId: model.id,
            provider: model.provider,
            kind: 'deprecated_mention',
            detail: `Model "${model.id}" appears near deprecation/retirement keywords in vendor docs.`,
            sourceUrl: src,
          });
        }
      }

      const maxSec = model.limits?.maxSeconds;
      if (typeof maxSec === 'number') {
        const secMatches = [...lower.matchAll(/\bmax(?:imum)?\s*(?:duration|length)?\s*[:=]?\s*(\d{1,3})\s*(?:s|sec|seconds)\b/gi)];
        for (const m of secMatches) {
          const docSec = Number(m[1]);
          if (Number.isFinite(docSec) && docSec > 0 && docSec !== maxSec) {
            diffs.push({
              modelId: model.id,
              provider: model.provider,
              kind: 'limit_mismatch',
              detail: `Catalog maxSeconds=${maxSec} differs from vendor doc mention (${docSec}s).`,
              sourceUrl: src,
            });
            break;
          }
        }
      }
    }
  }

  return diffs;
}

export async function runProviderAndCapabilityWatch(
  appRoot: string,
  opts: { fetchFn?: typeof fetch; timeoutMs?: number } = {},
): Promise<{
  checkedAt: string;
  watchResults: { provider: string; url: string; ok: boolean; status?: number; deprecationSignals: number }[];
  capabilityDiffs: CapabilityDiffItem[];
}> {
  const fetchImpl = opts.fetchFn ?? globalThis.fetch;
  const timeoutMs = opts.timeoutMs ?? 8000;
  const capPath = path.join(appRoot, 'resources', 'video_model_capabilities.json');
  const capJson = fs.existsSync(capPath)
    ? (JSON.parse(fs.readFileSync(capPath, 'utf8')) as { models?: CapabilityModelEntry[] })
    : { models: [] };
  const models = capJson.models ?? [];

  const urlsToFetch = new Set<string>();
  for (const t of PROVIDER_WATCH_TARGETS) {
    urlsToFetch.add(t.modelsUrl);
    urlsToFetch.add(t.deprecationsUrl);
  }
  for (const m of models) {
    for (const s of m.sources ?? []) {
      if (/^https?:\/\//i.test(s)) urlsToFetch.add(s);
    }
  }

  const docsByUrl: Record<string, { ok: boolean; text: string; status?: number }> = {};
  for (const url of urlsToFetch) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, { redirect: 'follow', signal: controller.signal });
      const text = res.ok ? await res.text() : '';
      docsByUrl[url] = { ok: res.ok, text, status: res.status };
    } catch {
      docsByUrl[url] = { ok: false, text: '', status: 0 };
    } finally {
      clearTimeout(timer);
    }
  }

  const watchResults = PROVIDER_WATCH_TARGETS.flatMap((t) =>
    [t.modelsUrl, t.deprecationsUrl].map((url) => {
      const doc = docsByUrl[url] ?? { ok: false, text: '', status: 0 };
      const signals = (doc.text.match(/\b(deprecated|retired|sunset|discontinued)\b/gi) ?? []).length;
      return { provider: t.provider, url, ok: doc.ok, status: doc.status, deprecationSignals: signals };
    }),
  );

  const capabilityDiffs = diffCapabilitiesAgainstVendorDocs(models, docsByUrl);
  return {
    checkedAt: new Date().toISOString(),
    watchResults,
    capabilityDiffs,
  };
}

export function formatProviderWatchMarkdown(report: {
  checkedAt: string;
  watchResults: { provider: string; url: string; ok: boolean; status?: number; deprecationSignals: number }[];
  capabilityDiffs: CapabilityDiffItem[];
}): string {
  const lines = [
    `## Weekly Provider & Capability Diff Report (${report.checkedAt})`,
    '',
    '### Provider Pages',
    '| Provider | URL | Status | Deprecation mentions |',
    '| --- | --- | --- | --- |',
  ];
  for (const w of report.watchResults) {
    lines.push(`| ${w.provider} | ${w.url} | ${w.ok ? 'OK' : `HTTP ${w.status ?? 0}`} | ${w.deprecationSignals} |`);
  }
  lines.push('', `### Capability Diffs (${report.capabilityDiffs.length})`);
  if (report.capabilityDiffs.length === 0) {
    lines.push('No mismatches or deprecation mentions detected against `resources/video_model_capabilities.json`.');
  } else {
    for (const d of report.capabilityDiffs) {
      lines.push(`- **${d.modelId}** (${d.provider}, \`${d.kind}\`): ${d.detail} ([source](${d.sourceUrl}))`);
    }
  }
  return lines.join('\n') + '\n';
}

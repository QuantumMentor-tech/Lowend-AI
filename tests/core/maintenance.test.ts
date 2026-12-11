import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkCatalogLinks,
  diffCapabilitiesAgainstVendorDocs,
  extractCatalogUrls,
  formatBrokenLinksMarkdown,
} from '../../src/core/maintenance';

describe('maintenance checks', () => {
  it('extracts URLs from bundled model catalogs and capabilities', () => {
    const root = path.resolve(__dirname, '../..');
    const urls = extractCatalogUrls(root);
    expect(urls.length).toBeGreaterThan(5);
    expect(urls.some((u) => u.url.startsWith('https://'))).toBe(true);
  });

  it('performs HEAD checks with GET fallback and reports broken links', async () => {
    const entries = [
      { sourceFile: 'a.json', id: 'm1', url: 'https://example.test/ok' },
      { sourceFile: 'a.json', id: 'm2', url: 'https://example.test/head-405' },
      { sourceFile: 'a.json', id: 'm3', url: 'https://example.test/missing' },
    ];
    const fetchMock = (async (url: string, init?: RequestInit) => {
      if (url.endsWith('/ok')) return { ok: true, status: 200 } as Response;
      if (url.endsWith('/head-405')) {
        return (init?.method === 'HEAD' ? { ok: false, status: 405 } : { ok: true, status: 206 }) as Response;
      }
      return { ok: false, status: 404 } as Response;
    }) as unknown as typeof fetch;

    const summary = await checkCatalogLinks(entries, { fetchFn: fetchMock });
    expect(summary.total).toBe(3);
    expect(summary.passed).toBe(2);
    expect(summary.broken).toHaveLength(1);
    expect(summary.broken[0].id).toBe('m3');
    expect(formatBrokenLinksMarkdown(summary)).toContain('https://example.test/missing');
  });

  it('diffs vendor docs against video_model_capabilities.json for deprecations and limit changes', () => {
    const models = [
      {
        id: 'gemini-omni-1.2-flash',
        provider: 'gemini',
        sources: ['https://ai.google.dev/gemini-api/docs/video'],
        limits: { maxSeconds: 15 },
      },
    ];
    const diffs = diffCapabilitiesAgainstVendorDocs(models, {
      'https://ai.google.dev/gemini-api/docs/video': {
        ok: true,
        text: 'Notice: gemini-omni-1.2-flash is deprecated as of 2026-12. Max duration: 10 seconds.',
      },
    });
    expect(diffs.some((d) => d.kind === 'deprecated_mention')).toBe(true);
    expect(diffs.some((d) => d.kind === 'limit_mismatch')).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseCatalog } from '../../src/core/providers/catalog';

const FILE = path.join(process.cwd(), 'resources', 'catalog.json');

function load() {
  return parseCatalog(JSON.parse(readFileSync(FILE, 'utf8')));
}

describe('shipped catalog', () => {
  it('parses with no issues', () => {
    const { issues } = load();
    expect(issues).toEqual([]);
  });

  it('wires the two real LLM providers to their protocol adapters', () => {
    const { catalog } = load();
    expect(catalog.providers.openrouter).toMatchObject({
      api: 'openrouter-responses',
      auth: 'bearer',
      enabled: true,
    });
    expect(catalog.providers.gemini).toMatchObject({
      api: 'gemini-generate-content',
      auth: 'x-goog-api-key',
      enabled: true,
    });
    expect(catalog.providers.openrouter.baseUrl).toMatch(/^https:\/\//);
  });

  it('has usable, positively priced LLM offerings for both providers', () => {
    const { catalog } = load();
    const llm = catalog.offerings.filter((o) => o.kind === 'llm' && o.enabled);
    expect(llm.length).toBeGreaterThanOrEqual(4);
    expect(llm.some((o) => o.provider === 'openrouter')).toBe(true);
    expect(llm.some((o) => o.provider === 'gemini')).toBe(true);
    for (const offering of llm) {
      expect(offering.pricing.unit).toBe('llm_tokens');
      expect(offering.pricing.inputPer1k).toBeGreaterThan(0);
      expect(offering.pricing.outputPer1k).toBeGreaterThan(0);
      expect(catalog.providers[offering.provider]?.enabled).toBe(true);
    }
  });

  it('documents every capability kind in the schema', () => {
    const { catalog } = load();
    const kinds = new Set(catalog.offerings.map((o) => o.kind));
    for (const kind of ['llm', 'image', 'video', 'tts', 'music', 'sfx', 'stock']) {
      expect(kinds.has(kind as never)).toBe(true);
    }
    // TTS, stock and image generation are implemented; the rest are still pending.
    const undone = catalog.offerings.filter((o) => ['video', 'music', 'sfx'].includes(o.kind));
    expect(undone.every((o) => !o.enabled)).toBe(true);

    const image = catalog.offerings.filter((o) => o.kind === 'image' && o.enabled);
    const stock = catalog.offerings.filter((o) => o.kind === 'stock' && o.enabled);
    expect(image.length).toBeGreaterThanOrEqual(1);
    expect(stock.length).toBeGreaterThanOrEqual(2);
    expect(catalog.providers.pexels?.enabled).toBe(true);
    expect(catalog.providers.pixabay?.enabled).toBe(true);

    const tts = catalog.offerings.filter((o) => o.kind === 'tts' && o.enabled);
    expect(tts.length).toBeGreaterThanOrEqual(2);
    // The free Edge engine must be usable without a key.
    expect(catalog.providers.edge?.requiresKey).toBe(false);
    expect(catalog.providers.edge?.voices?.length).toBeGreaterThanOrEqual(3);
    expect(catalog.providers.openai?.voices?.length).toBeGreaterThanOrEqual(3);
  });
});

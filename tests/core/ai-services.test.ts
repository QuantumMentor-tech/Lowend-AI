import { describe, expect, it } from 'vitest';
import { ProviderRouter } from '../../src/core/providers/router';
import { ProviderError } from '../../src/core/providers/errors';
import { writeScript } from '../../src/core/ai/scriptWriter';
import { runHookDoctor } from '../../src/core/ai/hookDoctor';
import { improveScript } from '../../src/core/ai/improveScript';
import { extractJsonObject } from '../../src/core/ai/json';
import type { ProviderAdapter, ProviderCallResult } from '../../src/core/providers/types';
import type { Catalog } from '../../src/shared/providers';

const CATALOG: Catalog = {
  version: 1,
  currency: 'USD',
  updatedAt: '',
  providers: {
    test: { label: 'Test', baseUrl: 'https://test.local', api: 'api-test', auth: 'bearer', enabled: true },
  },
  offerings: [
    {
      id: 'test/model',
      kind: 'llm',
      provider: 'test',
      model: 'model',
      label: 'Test model',
      enabled: true,
      pricing: { unit: 'llm_tokens', inputPer1k: 0.001, outputPer1k: 0.002 },
      capabilities: { kind: 'llm' },
    },
  ],
};

const VALID_SCRIPT = [
  '[TITLE: The Lantern]',
  '[CAST: Mara = a keeper in a yellow coat]',
  '[PLACE: Lighthouse = a white tower]',
  '# Chapter 1',
  '[IMG: @Mara at the @Lighthouse]',
  'Mara lit the lamp.',
  '@Mara: Another storm.',
].join('\n');

const INVALID_SCRIPT = '[TITLE: T]\n[IMG: x]\n@Ghost: boo';

function scriptedRouter(responses: (string | Error)[]) {
  let index = 0;
  const adapter: ProviderAdapter = {
    api: 'api-test',
    kind: 'llm',
    async run(): Promise<ProviderCallResult> {
      const next = responses[Math.min(index, responses.length - 1)];
      index += 1;
      if (next instanceof Error) throw next;
      return { text: next, usage: { inputTokens: 1000, outputTokens: 2000 } };
    },
  };
  const router = new ProviderRouter({
    catalog: CATALOG,
    adapters: { 'api-test': adapter },
    hasKey: () => true,
    apiKeyFor: () => 'key',
    providerEnabled: () => true,
    fetch: async () => ({ ok: true, status: 200, text: async () => '{}' }),
    retry: { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 1 },
    sleep: async () => undefined,
  });
  return { router, calls: () => index };
}

describe('Script Writer', () => {
  it('returns a clean script and skips the repair pass', async () => {
    const { router, calls } = scriptedRouter([VALID_SCRIPT]);
    const result = await writeScript(router, {
      projectId: 'p1',
      topic: 'a lighthouse',
      minutes: 5,
      tone: 'calm',
      facts: 'fiction',
    });

    expect(result.script).toBe(VALID_SCRIPT);
    expect(result.repaired).toBe(false);
    expect(result.diagnostics).toEqual([]);
    expect(calls()).toBe(1);
    expect(result.call.cost.actual).toBeCloseTo(0.005, 6);
    expect(result.call.cost.estimated).toBeGreaterThan(0);
  });

  it('repairs once when the Doctor finds problems, and reports the fix', async () => {
    const { router, calls } = scriptedRouter([INVALID_SCRIPT, VALID_SCRIPT]);
    const result = await writeScript(router, {
      projectId: 'p1',
      topic: 'ghosts',
      minutes: 5,
      tone: 'suspenseful',
      facts: 'fiction',
    });

    expect(calls()).toBe(2);
    expect(result.repaired).toBe(true);
    expect(result.script).toBe(VALID_SCRIPT);
    expect(result.diagnostics).toEqual([]);
    expect(result.repairNote).toContain('fixed every format issue');
    // Both calls are billed.
    expect(result.call.cost.actual).toBeCloseTo(0.01, 6);
  });

  it('keeps the repair when problems remain and says so', async () => {
    const { router } = scriptedRouter([INVALID_SCRIPT, INVALID_SCRIPT]);
    const result = await writeScript(router, {
      projectId: 'p1',
      topic: 'ghosts',
      minutes: 5,
      tone: 'suspenseful',
      facts: 'fiction',
    });

    expect(result.repaired).toBe(true);
    expect(result.repairNote).toContain('remain');
    expect(result.diagnostics.some((d) => d.code === 'unknown-name')).toBe(true);
  });

  it('still returns the first script when the repair call fails', async () => {
    const { router } = scriptedRouter([
      INVALID_SCRIPT,
      new ProviderError({ code: 'auth', provider: 'test', message: 'bad key' }),
    ]);
    const result = await writeScript(router, {
      projectId: 'p1',
      topic: 'ghosts',
      minutes: 5,
      tone: 'calm',
      facts: 'fiction',
    });

    expect(result.script).toBe(INVALID_SCRIPT);
    expect(result.repairNote).toContain('Automatic repair failed');
    expect(result.diagnostics.length).toBeGreaterThan(0);
  });
});

describe('Hook Doctor', () => {
  it('parses a fenced JSON report', async () => {
    const answer = [
      '```json',
      JSON.stringify({
        score: 81,
        verdict: 'Strong opening.',
        issues: ['No name yet'],
        hooks: [
          { text: 'The lamp went out.', why: 'Creates a question.' },
          { text: 'Rain, then silence.', why: 'Sets mood.' },
        ],
      }),
      '```',
    ].join('\n');
    const { router } = scriptedRouter([answer]);
    const result = await runHookDoctor(router, { projectId: 'p1', script: VALID_SCRIPT });

    expect(result.report.score).toBe(81);
    expect(result.report.hooks).toHaveLength(2);
    expect(result.report.hooks[0].text).toBe('The lamp went out.');
    expect(result.call.cost.actual).toBeGreaterThan(0);
  });

  it('rejects an answer that is not a hook report', async () => {
    const { router } = scriptedRouter(['I think the hook is fine, honestly.']);
    await expect(runHookDoctor(router, { projectId: 'p1', script: VALID_SCRIPT })).rejects.toMatchObject({
      code: 'bad_request',
    });
  });

  it('clamps the score into 0-100', async () => {
    const { router } = scriptedRouter([
      JSON.stringify({ score: 250, verdict: 'x', issues: [], hooks: [{ text: 'a', why: 'b' }] }),
    ]);
    const result = await runHookDoctor(router, { projectId: 'p1', script: VALID_SCRIPT });
    expect(result.report.score).toBe(100);
  });
});

describe('Improve Script', () => {
  it('returns a diff of the rewrite without touching the original', async () => {
    const improved = VALID_SCRIPT.replace('Mara lit the lamp.', 'Mara climbed the stairs and lit the lamp.');
    const { router } = scriptedRouter([improved]);
    const original = VALID_SCRIPT;

    const result = await improveScript(router, { projectId: 'p1', script: original, instructions: 'more detail' });

    expect(original).toBe(VALID_SCRIPT);
    expect(result.script).toContain('climbed the stairs');
    const removed = result.diff.filter((l) => l.type === 'del');
    const added = result.diff.filter((l) => l.type === 'add');
    expect(removed).toHaveLength(1);
    expect(added).toHaveLength(1);
    expect(result.diff.some((l) => l.type === 'same')).toBe(true);
  });

  it('rejects an empty rewrite', async () => {
    const { router } = scriptedRouter(['   ']);
    await expect(improveScript(router, { projectId: 'p1', script: VALID_SCRIPT })).rejects.toMatchObject({
      code: 'bad_request',
    });
  });
});

describe('json extraction', () => {
  it('finds a balanced object inside prose and fences', () => {
    expect(extractJsonObject('here: {"a": {"b": 1}} thanks')).toEqual({ a: { b: 1 } });
    expect(extractJsonObject('no json here')).toBeNull();
    expect(extractJsonObject('{"broken": ')).toBeNull();
    expect(extractJsonObject('text {"a":"has } brace"} end')).toEqual({ a: 'has } brace' });
  });
});

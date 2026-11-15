import { describe, expect, it } from 'vitest';
import { parseCatalog, availableOfferings } from '../../src/core/providers/catalog';
import { costFromUsage, estimateCost, formatUsd } from '../../src/core/providers/pricing';
import {
  ProviderError,
  codeForStatus,
  httpError,
  isRetryable,
  normalizeError,
  retryDelay,
  DEFAULT_RETRY_POLICY,
} from '../../src/core/providers/errors';
import type { Catalog, Offering } from '../../src/shared/providers';
import type { LLMRequest } from '../../src/core/providers/types';

const CATALOG: Catalog = {
  version: 1,
  currency: 'USD',
  updatedAt: '2026-11-15',
  providers: {
    a: { label: 'A', baseUrl: 'https://a.test/v1', api: 'api-a', auth: 'bearer', enabled: true },
    b: { label: 'B', baseUrl: 'https://b.test/v1', api: 'api-b', auth: 'bearer', enabled: true },
    off: { label: 'Off', baseUrl: 'https://c.test', api: 'api-c', auth: 'bearer', enabled: false },
  },
  offerings: [
    {
      id: 'a/model-1',
      kind: 'llm',
      provider: 'a',
      model: 'model-1',
      label: 'A model 1',
      enabled: true,
      pricing: { unit: 'llm_tokens', inputPer1k: 0.001, outputPer1k: 0.005 },
      capabilities: { kind: 'llm', contextTokens: 1000, json: true },
    },
    {
      id: 'b/model-1',
      kind: 'llm',
      provider: 'b',
      model: 'model-1',
      label: 'B model 1',
      enabled: true,
      pricing: { unit: 'llm_tokens', inputPer1k: 0.002, outputPer1k: 0.006 },
      capabilities: { kind: 'llm' },
    },
    {
      id: 'off/model-1',
      kind: 'llm',
      provider: 'off',
      model: 'model-1',
      label: 'Disabled provider',
      enabled: true,
      pricing: { unit: 'llm_tokens', inputPer1k: 0.001, outputPer1k: 0.001 },
      capabilities: { kind: 'llm' },
    },
    {
      id: 'a/model-off',
      kind: 'llm',
      provider: 'a',
      model: 'model-off',
      label: 'Disabled offering',
      enabled: false,
      pricing: { unit: 'llm_tokens', inputPer1k: 0.001, outputPer1k: 0.001 },
      capabilities: { kind: 'llm' },
    },
  ],
};

const offering = CATALOG.offerings[0];

function llm(messages: LLMRequest['messages'], maxOutputTokens = 100): LLMRequest {
  return { kind: 'llm', messages, maxOutputTokens };
}

describe('pricing', () => {
  it('estimates LLM input + output from catalog rates', () => {
    const request = llm([{ role: 'user', content: 'x'.repeat(400) }], 1000);
    const estimate = estimateCost(offering, request);
    // 400 chars ≈ 100 tokens + 8 overhead; 1000 output tokens
    expect(estimate.amount).toBeCloseTo((108 / 1000) * 0.001 + (1000 / 1000) * 0.005, 6);
    expect(estimate.breakdown).toHaveLength(2);
    expect(estimate.currency).toBe('USD');
  });

  it('charges the real token usage after the call', () => {
    expect(costFromUsage(offering, { inputTokens: 1000, outputTokens: 2000 })).toBeCloseTo(0.011, 6);
  });

  it('honours a minimum and per-unit prices for media', () => {
    const image: Offering = {
      ...offering,
      kind: 'image',
      pricing: { unit: 'image', perUnit: 0.02, minimum: 0.05 },
    };
    expect(estimateCost(image, { kind: 'image', prompt: 'a cat', count: 3 }).amount).toBe(0.06);
    expect(estimateCost(image, { kind: 'image', prompt: 'a cat', count: 1 }).amount).toBe(0.05);
    expect(costFromUsage(image, { units: 2 })).toBe(0.05);
  });

  it('prices seconds, characters and requests', () => {
    const video: Offering = { ...offering, kind: 'video', pricing: { unit: 'video_second', perUnit: 0.05 } };
    expect(estimateCost(video, { kind: 'video', prompt: 'x', seconds: 8 }).amount).toBeCloseTo(0.4, 6);

    const tts: Offering = { ...offering, kind: 'tts', pricing: { unit: 'tts_1k_chars', perUnit: 0.015 } };
    expect(estimateCost(tts, { kind: 'tts', text: 'a'.repeat(2500) }).amount).toBeCloseTo(0.045, 6);

    const sfx: Offering = { ...offering, kind: 'sfx', pricing: { unit: 'request', perUnit: 0.01 } };
    expect(estimateCost(sfx, { kind: 'sfx', prompt: 'boom' }).amount).toBeCloseTo(0.01, 6);
  });

  it('formats money for badges', () => {
    expect(formatUsd(0.0021)).toBe('$0.0021');
    expect(formatUsd(0.021)).toBe('$0.021');
    expect(formatUsd(1.234)).toBe('$1.23');
  });
});

describe('error normalisation', () => {
  it('maps HTTP statuses to stable codes', () => {
    expect(codeForStatus(401)).toBe('auth');
    expect(codeForStatus(402)).toBe('quota');
    expect(codeForStatus(429)).toBe('rate_limit');
    expect(codeForStatus(404)).toBe('unsupported');
    expect(codeForStatus(500)).toBe('server');
    expect(codeForStatus(400)).toBe('bad_request');
  });

  it('keeps the provider message from an error body', () => {
    const err = httpError('openrouter', 429, JSON.stringify({ error: { message: 'slow down' } }));
    expect(err.code).toBe('rate_limit');
    expect(err.message).toContain('slow down');
    expect(err.retryable).toBe(true);
  });

  it('normalises thrown values', () => {
    const abort = new Error('aborted');
    abort.name = 'AbortError';
    expect(normalizeError(abort, 'p').code).toBe('timeout');
    expect(normalizeError(new TypeError('fetch failed'), 'p').code).toBe('network');
    expect(normalizeError(new ProviderError({ code: 'auth', provider: 'p', message: 'x' }), 'p').code).toBe('auth');
    expect(normalizeError('boom', 'p').code).toBe('unknown');
  });

  it('retries only transient failures, with capped backoff', () => {
    expect(
      isRetryable(new ProviderError({ code: 'rate_limit', provider: 'p', message: 'x' }), DEFAULT_RETRY_POLICY),
    ).toBe(true);
    expect(isRetryable(new ProviderError({ code: 'auth', provider: 'p', message: 'x' }), DEFAULT_RETRY_POLICY)).toBe(
      false,
    );
    expect(
      isRetryable(new ProviderError({ code: 'canceled', provider: 'p', message: 'x' }), DEFAULT_RETRY_POLICY),
    ).toBe(false);

    const policy = { maxAttempts: 5, baseDelayMs: 100, maxDelayMs: 500 };
    expect(retryDelay(1, policy)).toBeGreaterThanOrEqual(100);
    expect(retryDelay(3, policy)).toBeGreaterThanOrEqual(400);
    expect(retryDelay(10, policy)).toBeLessThanOrEqual(625);
  });
});

describe('catalog', () => {
  it('parses a valid document', () => {
    const { catalog, issues } = parseCatalog({
      version: 2,
      currency: 'EUR',
      updatedAt: '2026-01-01',
      providers: { p: { label: 'P', baseUrl: 'https://p.test', api: 'api-p', auth: 'bearer', enabled: true } },
      offerings: [
        {
          id: 'p/m',
          kind: 'llm',
          provider: 'p',
          model: 'm',
          enabled: true,
          pricing: { unit: 'llm_tokens', inputPer1k: 0.001, outputPer1k: 0.002 },
        },
      ],
    });
    expect(issues).toEqual([]);
    expect(catalog.version).toBe(2);
    expect(catalog.currency).toBe('EUR');
    expect(catalog.offerings[0].label).toBe('p/m');
    expect(catalog.offerings[0].capabilities.kind).toBe('llm');
  });

  it('drops bad entries and reports why', () => {
    const { catalog, issues } = parseCatalog({
      providers: {
        p: { baseUrl: 'https://p.test', api: 'api-p', auth: 'bearer' },
        bad: { baseUrl: 'not-a-url', api: 'x' },
      },
      offerings: [
        { id: 'x', kind: 'nope', provider: 'p', model: 'm', pricing: { unit: 'request' } },
        { id: 'y', kind: 'llm', provider: 'ghost', model: 'm', pricing: { unit: 'llm_tokens', inputPer1k: 1 } },
        { id: 'z', kind: 'llm', provider: 'p', model: '', pricing: { unit: 'llm_tokens', inputPer1k: 1 } },
        { id: 'w', kind: 'llm', provider: 'p', model: 'm', pricing: { unit: 'bogus' } },
        { id: 'ok', kind: 'llm', provider: 'p', model: 'm', pricing: { unit: 'llm_tokens', inputPer1k: 0.1 } },
        { id: 'ok', kind: 'llm', provider: 'p', model: 'm2', pricing: { unit: 'llm_tokens', inputPer1k: 0.1 } },
      ],
    });
    expect(catalog.offerings.map((o) => o.id)).toEqual(['ok']);
    expect(issues.length).toBeGreaterThanOrEqual(5);
    expect(issues.some((i) => i.includes('baseUrl'))).toBe(true);
    expect(issues.some((i) => i.includes('duplicate'))).toBe(true);
  });

  it('lists only enabled offerings with a key on an enabled provider', () => {
    const usable = availableOfferings(CATALOG, 'llm', {
      hasKey: (provider) => provider !== 'b',
      providerEnabled: () => true,
    });
    expect(usable.map((o) => o.id)).toEqual(['a/model-1']);
  });
});

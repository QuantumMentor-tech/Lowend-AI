import { describe, expect, it, vi } from 'vitest';
import { ProviderRouter, type AttemptRecord } from '../../src/core/providers/router';
import { ProviderAggregateError, ProviderError } from '../../src/core/providers/errors';
import type { Catalog } from '../../src/shared/providers';
import type { ProviderAdapter, ProviderCallResult } from '../../src/core/providers/types';

const CATALOG: Catalog = {
  version: 1,
  currency: 'USD',
  updatedAt: '',
  providers: {
    first: { label: 'First', baseUrl: 'https://first.test/v1', api: 'api-first', auth: 'bearer', enabled: true },
    second: { label: 'Second', baseUrl: 'https://second.test/v1', api: 'api-second', auth: 'bearer', enabled: true },
  },
  offerings: [
    {
      id: 'first/model',
      kind: 'llm',
      provider: 'first',
      model: 'model-a',
      label: 'First model',
      enabled: true,
      pricing: { unit: 'llm_tokens', inputPer1k: 0.001, outputPer1k: 0.002 },
      capabilities: { kind: 'llm' },
    },
    {
      id: 'second/model',
      kind: 'llm',
      provider: 'second',
      model: 'model-b',
      label: 'Second model',
      enabled: true,
      pricing: { unit: 'llm_tokens', inputPer1k: 0.003, outputPer1k: 0.004 },
      capabilities: { kind: 'llm' },
    },
  ],
};

const okResult = (text: string): ProviderCallResult => ({
  text,
  usage: { inputTokens: 1000, outputTokens: 2000 },
});

function adapter(api: string, handler: (call: number) => Promise<ProviderCallResult>): ProviderAdapter {
  let calls = 0;
  return {
    api,
    kind: 'llm',
    run: () => {
      calls += 1;
      return handler(calls);
    },
  };
}

function makeRouter(
  adapters: Record<string, ProviderAdapter>,
  overrides: Partial<ConstructorParameters<typeof ProviderRouter>[0]> = {},
) {
  const attempts: AttemptRecord[] = [];
  const router = new ProviderRouter({
    catalog: CATALOG,
    adapters,
    hasKey: () => true,
    apiKeyFor: () => 'test-key',
    providerEnabled: () => true,
    fetch: async () => ({ ok: true, status: 200, text: async () => '{}' }),
    retry: { maxAttempts: 3, baseDelayMs: 1, maxDelayMs: 2 },
    sleep: async () => undefined,
    onAttempt: (record) => attempts.push(record),
    ...overrides,
  });
  return { router, attempts };
}

const request = {
  kind: 'llm' as const,
  messages: [{ role: 'user' as const, content: 'hello' }],
  maxOutputTokens: 100,
};

describe('ProviderRouter', () => {
  it('runs the first enabled provider and records estimate vs actual', async () => {
    const { router, attempts } = makeRouter({ 'api-first': adapter('api-first', async () => okResult('hi')) });
    const result = await router.run(request, { projectId: 'p1', action: 'script-writer' });

    expect(result.asset.text).toBe('hi');
    expect(result.provider).toBe('first');
    expect(result.attempts).toBe(1);
    // 1000 in * 0.001/1k + 2000 out * 0.002/1k
    expect(result.cost.actual).toBeCloseTo(0.005, 6);
    expect(result.cost.estimated).toBeGreaterThan(0);
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({ status: 'ok', projectId: 'p1', action: 'script-writer' });
  });

  it('retries a transient failure and then succeeds', async () => {
    const { router } = makeRouter({
      'api-first': adapter('api-first', async (call) => {
        if (call < 3) throw new ProviderError({ code: 'rate_limit', provider: 'first', message: 'slow down' });
        return okResult('finally');
      }),
    });
    const result = await router.run(request);
    expect(result.asset.text).toBe('finally');
    expect(result.attempts).toBe(3);
  });

  it('fails over to the next enabled provider after the retry budget', async () => {
    const { router, attempts } = makeRouter({
      'api-first': adapter('api-first', async () => {
        throw new ProviderError({ code: 'server', provider: 'first', message: 'down' });
      }),
      'api-second': adapter('api-second', async () => okResult('from second')),
    });
    const result = await router.run(request);

    expect(result.asset.text).toBe('from second');
    expect(result.provider).toBe('second');
    expect(result.attempts).toBe(1);
    expect(attempts.filter((a) => a.provider === 'first' && a.status === 'failed')).toHaveLength(3);
    expect(attempts.at(-1)).toMatchObject({ provider: 'second', status: 'ok' });
  });

  it('does not retry a non-retryable auth error and moves on', async () => {
    const first = adapter('api-first', async () => {
      throw new ProviderError({ code: 'auth', provider: 'first', message: 'bad key' });
    });
    const { router, attempts } = makeRouter({
      'api-first': first,
      'api-second': adapter('api-second', async () => okResult('ok')),
    });
    const result = await router.run(request);
    expect(result.provider).toBe('second');
    expect(attempts.filter((a) => a.provider === 'first')).toHaveLength(1);
  });

  it('throws one aggregate error with the whole attempt log when everything fails', async () => {
    const { router } = makeRouter({
      'api-first': adapter('api-first', async () => {
        throw new ProviderError({ code: 'server', provider: 'first', message: 'down' });
      }),
      'api-second': adapter('api-second', async () => {
        throw new ProviderError({ code: 'timeout', provider: 'second', message: 'slow' });
      }),
    });

    await expect(router.run(request)).rejects.toBeInstanceOf(ProviderAggregateError);
    try {
      await router.run(request);
    } catch (err) {
      const aggregate = err as ProviderAggregateError;
      expect(aggregate.attempts).toHaveLength(6);
      expect(aggregate.message).toContain('All llm providers failed');
      expect(aggregate.last?.code).toBe('timeout');
    }
  });

  it('refuses to run when no provider has a key', async () => {
    const { router } = makeRouter({}, { hasKey: () => false });
    await expect(router.run(request)).rejects.toMatchObject({ code: 'config' });
    expect(router.estimate(request).available).toBe(false);
  });

  it('reports an estimate for the provider that would be used', () => {
    const { router } = makeRouter({});
    const estimate = router.estimate(request);
    expect(estimate.available).toBe(true);
    expect(estimate.offering?.id).toBe('first/model');
    expect(estimate.estimate?.amount).toBeGreaterThan(0);
  });

  it('does not fail over after the user cancels', async () => {
    const controller = new AbortController();
    const second = vi.fn(async () => okResult('second'));
    const { router } = makeRouter({
      'api-first': {
        api: 'api-first',
        kind: 'llm',
        run: async () => {
          controller.abort();
          const err = new Error('aborted');
          err.name = 'AbortError';
          throw err;
        },
      },
      'api-second': { api: 'api-second', kind: 'llm', run: second },
    });

    await expect(router.run(request, { signal: controller.signal })).rejects.toMatchObject({ code: 'canceled' });
    expect(second).not.toHaveBeenCalled();
  });

  it('records a failed attempt with zero actual cost', async () => {
    const { router, attempts } = makeRouter({
      'api-first': adapter('api-first', async () => {
        throw new ProviderError({ code: 'auth', provider: 'first', message: 'nope' });
      }),
      'api-second': adapter('api-second', async () => okResult('ok')),
    });
    await router.run(request);
    const failed = attempts.find((a) => a.status === 'failed');
    expect(failed).toMatchObject({ actual: 0, errorCode: 'auth' });
    expect(failed?.estimated).toBeGreaterThan(0);
  });
});

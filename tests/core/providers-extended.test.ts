import { describe, expect, it } from 'vitest';
import { openAiChatAdapter } from '../../src/core/providers/llm/openai-chat';
import { anthropicAdapter, ANTHROPIC_VERSION } from '../../src/core/providers/llm/anthropic';
import { openAiImagesAdapter } from '../../src/core/providers/image/openai';
import { geminiImageAdapter } from '../../src/core/providers/image/gemini';
import { falVideoAdapter } from '../../src/core/providers/video/fal';
import { detectProviderModels, parseModelList } from '../../src/core/providers/models';
import { normalizeError } from '../../src/core/providers/errors';
import { filterBlockedModels, isBlockedModelId } from '../../src/core/providers/blocked';
import { parseCapabilities } from '../../src/core/providers/capabilities';
import { parseCatalog } from '../../src/core/providers/catalog';
import type { ProviderCallContext, FetchLike, ProviderRequest } from '../../src/core/providers/types';
import type { Catalog, Offering, ProviderConfig } from '../../src/shared/providers';

const PROVIDERS: Record<string, ProviderConfig> = {
  openai: { label: 'OpenAI', baseUrl: 'https://api.test/v1', api: 'openai-chat', auth: 'bearer', enabled: true },
  anthropic: {
    label: 'Anthropic',
    baseUrl: 'https://anthropic.test/v1',
    api: 'anthropic-messages',
    auth: 'bearer',
    enabled: true,
    modelsPath: '/models',
  },
  gemini: { label: 'Gemini', baseUrl: 'https://gemini.test/v1beta', api: 'gemini-generate-content', auth: 'x-goog-api-key', enabled: true },
  fal: { label: 'fal', baseUrl: 'https://fal.test', api: 'fal-video', auth: 'bearer', enabled: true },
};

function offering(provider: string, kind: Offering['kind'], model: string, api?: string): Offering {
  return {
    id: `${provider}/${model}`,
    kind,
    provider,
    api,
    model,
    label: model,
    enabled: true,
    pricing: { unit: kind === 'llm' ? 'llm_tokens' : 'request', inputPer1k: 1, outputPer1k: 2, perUnit: 1 },
    capabilities: { kind },
  };
}

function context(providerId: string, fetch: FetchLike, item = offering(providerId, 'llm', 'model-1')): ProviderCallContext {
  return {
    offering: item,
    provider: PROVIDERS[providerId],
    apiKey: 'secret-key',
    signal: new AbortController().signal,
    fetch,
    now: () => 1000,
    requestId: 'req',
    meta: {},
  };
}

function fake(status: number, body: string) {
  const calls: { url: string; init: { method: string; headers: Record<string, string>; body?: string } }[] = [];
  const fn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return { ok: status >= 200 && status < 300, status, text: async () => body };
  };
  return { fn, calls };
}

const CHAT: ProviderRequest = {
  kind: 'llm',
  messages: [
    { role: 'system', content: 'Be brief.' },
    { role: 'user', content: 'Hi' },
  ],
  maxOutputTokens: 128,
  temperature: 0.2,
};

describe('OpenAI-compatible chat', () => {
  it('posts to /chat/completions and reads usage', async () => {
    const { fn, calls } = fake(200, JSON.stringify({ choices: [{ message: { content: 'Hello' } }], usage: { prompt_tokens: 5, completion_tokens: 2 } }));
    const result = await openAiChatAdapter.run(CHAT, context('openai', fn));
    expect(result.text).toBe('Hello');
    expect(result.usage).toMatchObject({ inputTokens: 5, outputTokens: 2 });
    expect(calls[0].url).toBe('https://api.test/v1/chat/completions');
    expect(calls[0].init.headers.Authorization).toBe('Bearer secret-key');
    expect(JSON.parse(calls[0].init.body ?? '{}').model).toBe('model-1');
  });

  it('normalises 401, 429 and malformed bodies', async () => {
    await expect(openAiChatAdapter.run(CHAT, context('openai', fake(401, '{"error":{"message":"bad key"}}').fn))).rejects.toMatchObject({ code: 'auth' });
    await expect(openAiChatAdapter.run(CHAT, context('openai', fake(429, '{"error":{"message":"slow down"}}').fn))).rejects.toMatchObject({ code: 'rate_limit' });
    await expect(openAiChatAdapter.run(CHAT, context('openai', fake(200, 'not json').fn))).rejects.toMatchObject({ code: 'server' });
  });
});

describe('Anthropic Messages', () => {
  it('uses x-api-key and the required version header', async () => {
    const { fn, calls } = fake(200, JSON.stringify({ content: [{ type: 'text', text: 'Claude' }], usage: { input_tokens: 3, output_tokens: 1 } }));
    const result = await anthropicAdapter.run(CHAT, context('anthropic', fn));
    expect(result.text).toBe('Claude');
    expect(calls[0].url).toBe('https://anthropic.test/v1/messages');
    expect(calls[0].init.headers['x-api-key']).toBe('secret-key');
    expect(calls[0].init.headers['anthropic-version']).toBe(ANTHROPIC_VERSION);
    const body = JSON.parse(calls[0].init.body ?? '{}');
    expect(body.system).toBe('Be brief.');
    expect(body.max_tokens).toBe(128);
  });

  it('normalises 401 and a malformed response', async () => {
    await expect(anthropicAdapter.run(CHAT, context('anthropic', fake(401, '{"error":{"message":"no"}}').fn))).rejects.toMatchObject({ code: 'auth' });
    await expect(anthropicAdapter.run(CHAT, context('anthropic', fake(200, '{').fn))).rejects.toMatchObject({ code: 'server' });
  });
});

describe('OpenAI Images', () => {
  it('decodes b64_json into bytes', async () => {
    const { fn, calls } = fake(200, JSON.stringify({ data: [{ b64_json: Buffer.from('png-bytes').toString('base64') }] }));
    const item = offering('openai', 'image', 'gpt-image-1', 'openai-images');
    const result = await openAiImagesAdapter.run({ kind: 'image', prompt: 'a cat', aspect: '16:9' }, context('openai', fn, item));
    expect(result.binary?.bytes.length).toBe(9);
    expect(calls[0].url).toBe('https://api.test/v1/images/generations');
    expect(JSON.parse(calls[0].init.body ?? '{}').size).toBe('1536x1024');
  });

  it('normalises 429 and malformed JSON', async () => {
    const item = offering('openai', 'image', 'gpt-image-1', 'openai-images');
    await expect(openAiImagesAdapter.run({ kind: 'image', prompt: 'x' }, context('openai', fake(429, '{}').fn, item))).rejects.toMatchObject({ code: 'rate_limit' });
    await expect(openAiImagesAdapter.run({ kind: 'image', prompt: 'x' }, context('openai', fake(200, 'nope').fn, item))).rejects.toMatchObject({ code: 'server' });
  });
});

describe('Gemini images', () => {
  it('reads inlineData parts', async () => {
    const { fn, calls } = fake(200, JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'AAAA' } }] } }] }));
    const item = offering('gemini', 'image', 'gemini-image', 'gemini-image');
    const result = await geminiImageAdapter.run({ kind: 'image', prompt: 'x' }, context('gemini', fn, item));
    expect(result.binary?.bytes).toHaveLength(3);
    expect(calls[0].url).toContain(':generateContent');
    expect(JSON.parse(calls[0].init.body ?? '{}').generationConfig.responseModalities).toEqual(['IMAGE']);
  });

  it('normalises malformed and empty responses', async () => {
    const item = offering('gemini', 'image', 'gemini-image', 'gemini-image');
    await expect(geminiImageAdapter.run({ kind: 'image', prompt: 'x' }, context('gemini', fake(200, 'bad').fn, item))).rejects.toMatchObject({ code: 'server' });
    await expect(geminiImageAdapter.run({ kind: 'image', prompt: 'x' }, context('gemini', fake(200, '{}').fn, item))).rejects.toMatchObject({ code: 'bad_request' });
  });
});

describe('fal video', () => {
  it('posts the model path and returns the clip URL', async () => {
    const { fn, calls } = fake(200, JSON.stringify({ video: { url: 'https://cdn/video.mp4', content_type: 'video/mp4', duration: 5 } }));
    const item = offering('fal', 'video', 'fal-ai/veo3', 'fal-video');
    const result = await falVideoAdapter.run({ kind: 'video', prompt: 'x', seconds: 5 }, context('fal', fn, item));
    expect(result.asset?.uri).toBe('https://cdn/video.mp4');
    expect(calls[0].url).toBe('https://fal.test/fal-ai/veo3');
    expect(calls[0].init.headers.Authorization).toBe('Key secret-key');
  });

  it('normalises 401, rate limits, malformed and empty responses', async () => {
    const item = offering('fal', 'video', 'fal-ai/veo3', 'fal-video');
    const run = (fn: FetchLike) => falVideoAdapter.run({ kind: 'video', prompt: 'x', seconds: 5 }, context('fal', fn, item));
    await expect(run(fake(401, '{}').fn)).rejects.toMatchObject({ code: 'auth' });
    await expect(run(fake(429, '{}').fn)).rejects.toMatchObject({ code: 'rate_limit' });
    await expect(run(fake(200, 'oops').fn)).rejects.toMatchObject({ code: 'server' });
    await expect(run(fake(200, '{}').fn)).rejects.toMatchObject({ code: 'server' });
  });
});

describe('timeouts', () => {
  it('maps AbortError to a retryable timeout', () => {
    const error = new Error('The operation was aborted');
    error.name = 'AbortError';
    expect(normalizeError(error, 'test')).toMatchObject({ code: 'timeout', retryable: true });
  });
});

describe('model detection', () => {
  it('parses OpenAI and Gemini lists and hides blocked ids', () => {
    expect(parseModelList('openai-chat', { data: [{ id: 'a' }, { id: 'b' }] })).toEqual(['a', 'b']);
    expect(parseModelList('gemini-generate-content', { models: [{ name: 'models/gemini-x' }] })).toEqual(['gemini-x']);
    expect(filterBlockedModels(['ok', 'sora-2', 'sora-2-pro', 'videos']).models).toEqual(['ok']);
    expect(isBlockedModelId('openai/sora-2-pro')).toBe(true);
  });

  it('fetches a model list with the provider auth and filters Sora', async () => {
    const { fn, calls } = fake(200, JSON.stringify({ data: [{ id: 'claude-a' }, { id: 'sora-2' }] }));
    const result = await detectProviderModels({
      providerId: 'anthropic',
      provider: PROVIDERS.anthropic,
      apiKey: 'k',
      fetch: fn,
      signal: new AbortController().signal,
      now: () => 123,
    });
    expect(result.ok).toBe(true);
    expect(result.models).toEqual(['claude-a']);
    expect(result.blocked).toEqual(['sora-2']);
    expect(calls[0].init.headers['x-api-key']).toBe('k');
    expect(result.fetchedAt).toBe(123);
  });

  it('discovers video and audio across Google model-list pages using the same key', async () => {
    const result = await detectProviderModels({
      providerId: 'gemini',
      provider: { label: 'Google', baseUrl: 'https://gemini.test/v1beta', api: 'gemini-generate-content',
        auth: 'x-goog-api-key', enabled: true, modelsPath: '/models?pageSize=1000' },
      apiKey: 'fixture-key',
      fetch: async (url, init) => {
        expect(init.headers['x-goog-api-key']).toBe('fixture-key');
        const page = new URL(url).searchParams.get('pageToken');
        if (!page) return Response.json({ models: [{ name: 'models/gemini-3.8-flash-tts' }], nextPageToken: 'second+page' });
        expect(page).toBe('second+page');
        return Response.json({ models: [{ name: 'models/gemini-omni-1.2-flash' }, { name: 'models/lyria-4' }] });
      },
      signal: new AbortController().signal,
      now: () => 1,
    });
    expect(result.models).toEqual(['gemini-3.8-flash-tts', 'gemini-omni-1.2-flash', 'lyria-4']);
    expect(result.ok).toBe(true);
  });

  it('reports no list endpoint and normalises 401/malformed responses', async () => {
    const noList = await detectProviderModels({
      providerId: 'openai',
      provider: { ...PROVIDERS.openai, modelsPath: undefined },
      apiKey: 'k',
      fetch: fake(200, '{}').fn,
      signal: new AbortController().signal,
      now: () => 1,
    });
    expect(noList.code).toBe('no-list-endpoint');
    const auth = await detectProviderModels({
      providerId: 'anthropic',
      provider: PROVIDERS.anthropic,
      apiKey: 'k',
      fetch: fake(401, '{}').fn,
      signal: new AbortController().signal,
      now: () => 1,
    });
    expect(auth.code).toBe('auth');
    const bad = await detectProviderModels({
      providerId: 'anthropic',
      provider: PROVIDERS.anthropic,
      apiKey: 'k',
      fetch: fake(200, 'nope').fn,
      signal: new AbortController().signal,
      now: () => 1,
    });
    expect(bad.code).toBe('server');
  });
});

describe('capability registry and catalog block list', () => {
  it('parses verified models with sources', () => {
    const registry = parseCapabilities({
      version: 1,
      updatedAt: '2026-12-11',
      models: [{ id: 'm', provider: 'p', label: 'M', verifiedOn: '2026-12-11', sources: ['https://x'], status: 'verified', limits: { maxSeconds: 8 } }],
    });
    expect(registry.models[0]).toMatchObject({ id: 'm', verifiedOn: '2026-12-11', sources: ['https://x'] });
  });

  it('drops a Sora offering from a catalog edit', () => {
    const catalog: Catalog = {
      version: 1,
      currency: 'USD',
      updatedAt: '',
      providers: { p: { label: 'P', baseUrl: 'https://p.test', api: 'openai-chat', auth: 'bearer', enabled: true } },
      offerings: [
        { id: 'p/sora', kind: 'video', provider: 'p', model: 'sora-2', label: 'Sora', enabled: true, pricing: { unit: 'request', perUnit: 1 }, capabilities: { kind: 'video' } },
        { id: 'p/ok', kind: 'llm', provider: 'p', model: 'ok', label: 'OK', enabled: true, pricing: { unit: 'llm_tokens', inputPer1k: 1, outputPer1k: 1 }, capabilities: { kind: 'llm' } },
      ],
    };
    const parsed = parseCatalog(catalog);
    expect(parsed.catalog.offerings.map((o) => o.model)).toEqual(['ok']);
    expect(parsed.issues.join(' ')).toContain('blocked model');
  });
});

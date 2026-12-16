import { describe, expect, it } from 'vitest';
import { extractOpenRouterText, openRouterAdapter } from '../../src/core/providers/llm/openrouter';
import { extractGeminiText, geminiAdapter, geminiInteractionsAdapter } from '../../src/core/providers/llm/gemini';
import { geminiMusicAdapter } from '../../src/core/providers/tts/generated-audio';
import { geminiOmniVideoAdapter, geminiVideoAdapter } from '../../src/core/providers/video/gemini';
import type { ProviderCallContext, FetchLike, LLMRequest } from '../../src/core/providers/types';
import type { Catalog } from '../../src/shared/providers';

const CATALOG: Catalog = {
  version: 1,
  currency: 'USD',
  updatedAt: '',
  providers: {
    openrouter: {
      label: 'OpenRouter',
      baseUrl: 'https://openrouter.test/api/v1',
      api: 'openrouter-responses',
      auth: 'bearer',
      enabled: true,
    },
    gemini: {
      label: 'Gemini',
      baseUrl: 'https://gemini.test/v1beta',
      api: 'gemini-generate-content',
      auth: 'x-goog-api-key',
      enabled: true,
    },
  },
  offerings: [
    {
      id: 'openrouter/model',
      kind: 'llm',
      provider: 'openrouter',
      model: 'vendor/model-1',
      label: 'OR',
      enabled: true,
      pricing: { unit: 'llm_tokens', inputPer1k: 0.001, outputPer1k: 0.002 },
      capabilities: { kind: 'llm' },
    },
    {
      id: 'gemini/model',
      kind: 'llm',
      provider: 'gemini',
      model: 'gemini-test',
      label: 'G',
      enabled: true,
      pricing: { unit: 'llm_tokens', inputPer1k: 0.001, outputPer1k: 0.002 },
      capabilities: { kind: 'llm' },
    },
  ],
};

function fakeFetch(status: number, body: string) {
  const calls: { url: string; init: { method: string; headers: Record<string, string>; body?: string } }[] = [];
  const fn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return { ok: status >= 200 && status < 300, status, text: async () => body };
  };
  return { fn, calls };
}

function context(providerId: 'openrouter' | 'gemini', fetch: FetchLike): ProviderCallContext {
  const offering = CATALOG.offerings.find((o) => o.provider === providerId)!;
  return {
    offering,
    provider: CATALOG.providers[providerId],
    apiKey: 'secret-key',
    signal: new AbortController().signal,
    fetch,
    now: () => 1000,
    requestId: 'req-1',
    meta: { projectId: 'p1', action: 'test' },
  };
}

const REQUEST: LLMRequest = {
  kind: 'llm',
  messages: [
    { role: 'system', content: 'You are a bot.' },
    { role: 'user', content: 'Say hi' },
  ],
  maxOutputTokens: 256,
  temperature: 0.3,
};

describe('OpenRouter adapter (Responses API)', () => {
  it('posts to /responses with bearer auth and the documented body', async () => {
    const { fn, calls } = fakeFetch(
      200,
      JSON.stringify({
        output: [{ type: 'message', content: [{ type: 'output_text', text: 'Hello!' }] }],
        usage: { input_tokens: 11, output_tokens: 7 },
      }),
    );

    const result = await openRouterAdapter.run(REQUEST, context('openrouter', fn));

    expect(result.text).toBe('Hello!');
    expect(result.usage).toMatchObject({ inputTokens: 11, outputTokens: 7 });

    const [{ url, init }] = calls;
    expect(url).toBe('https://openrouter.test/api/v1/responses');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer secret-key');
    const body = JSON.parse(init.body ?? '{}');
    expect(body.model).toBe('vendor/model-1');
    expect(body.max_output_tokens).toBe(256);
    expect(body.temperature).toBe(0.3);
    expect(body.input[0]).toEqual({
      type: 'message',
      role: 'system',
      content: [{ type: 'input_text', text: 'You are a bot.' }],
    });
  });

  it('asks for a JSON object when the request wants one', async () => {
    const { fn, calls } = fakeFetch(200, JSON.stringify({ output_text: '{}' }));
    await openRouterAdapter.run({ ...REQUEST, json: true }, context('openrouter', fn));
    expect(JSON.parse(calls[0].init.body ?? '{}').text).toEqual({ format: { type: 'json_object' } });
  });

  it('normalises rate limits and unexpected bodies', async () => {
    const rateLimited = fakeFetch(429, JSON.stringify({ error: { message: 'Too many requests' } }));
    await expect(openRouterAdapter.run(REQUEST, context('openrouter', rateLimited.fn))).rejects.toMatchObject({
      code: 'rate_limit',
      status: 429,
    });

    const html = fakeFetch(200, '<html>nope</html>');
    await expect(openRouterAdapter.run(REQUEST, context('openrouter', html.fn))).rejects.toMatchObject({
      code: 'server',
    });
  });

  it('joins multiple output_text parts and ignores empty output', async () => {
    expect(
      extractOpenRouterText({
        output: [
          { content: [{ type: 'output_text', text: 'one' }] },
          { content: [{ type: 'output_text', text: 'two' }] },
        ],
      }),
    ).toBe('one\ntwo');
    expect(extractOpenRouterText({ output: [] })).toBe('');
  });
});

describe('Gemini adapter (Interactions)', () => {
  it('sends the selected model and extracts final text and billable usage', async () => {
    const { fn, calls } = fakeFetch(200, JSON.stringify({
      steps: [
        { type: 'thought', content: [{ type: 'text', text: 'Internal reasoning' }] },
        { type: 'model_output', content: [{ type: 'text', text: '{"title":"The Harbor"}' }] },
      ],
      usage: { total_input_tokens: 10, total_output_tokens: 15, total_thought_tokens: 5 },
    }));
    const ctx = context('gemini', fn);
    ctx.offering = { ...ctx.offering, model: 'gemini-4-hydrogen' };

    const result = await geminiInteractionsAdapter.run({ ...REQUEST, json: true }, ctx);

    expect(calls[0].url).toBe('https://gemini.test/v1beta/interactions');
    expect(calls[0].init.headers).toMatchObject({
      'x-goog-api-key': 'secret-key',
      'Api-Revision': '2026-05-20',
    });
    expect(JSON.parse(calls[0].init.body ?? '{}')).toMatchObject({
      model: 'gemini-4-hydrogen',
      input: 'Say hi',
      store: false,
      system_instruction: 'You are a bot.',
      generation_config: { max_output_tokens: 256, thinking_level: 'low' },
      response_format: { type: 'text', mime_type: 'application/json' },
    });
    expect(result.text).toBe('{"title":"The Harbor"}');
    expect(result.usage).toMatchObject({ inputTokens: 10, outputTokens: 20 });
  });
});

describe('Google media adapters', () => {
  it('sends multiple reference images and ordered keyframes to Omni, then reads the actual video', async () => {
    const { fn, calls } = fakeFetch(200, JSON.stringify({
      steps: [{ type: 'model_output', content: [{ type: 'video', data: 'AQID' }] }],
    }));
    const ctx = context('gemini', fn);
    ctx.offering = { ...ctx.offering, model: 'gemini-omni-1.2-flash' };
    const image = (value: number) => ({ bytes: new Uint8Array([value]), mime: 'image/jpeg' });

    const result = await geminiOmniVideoAdapter.run({
      kind: 'video', prompt: 'The light turns as the boat moves.', seconds: 15, aspect: '9:16',
      firstFrame: image(1), lastFrame: image(2), references: [image(3), image(4)],
    }, ctx);

    const body = JSON.parse(calls[0].init.body ?? '{}');
    expect(calls[0].url).toBe('https://gemini.test/v1beta/interactions');
    expect(body.input.slice(0, 4).map((item: { data: string }) => item.data)).toEqual([
      'AQ==', 'Ag==', 'Aw==', 'BA==',
    ]);
    expect(body.input[4].text).toContain('end at Image 2');
    expect(body.response_format).toMatchObject({ type: 'video', duration: '10s', aspect_ratio: '9:16' });
    expect(Array.from(result.binary?.bytes ?? [])).toEqual([1, 2, 3]);
  });

  it('reads generated music audio from the Lyria output step', async () => {
    const { fn, calls } = fakeFetch(200, JSON.stringify({
      steps: [{ type: 'model_output', content: [{ type: 'audio', data: 'AQID' }] }],
    }));
    const ctx = context('gemini', fn);
    ctx.offering = { ...ctx.offering, model: 'lyria-3-clip-preview' };

    const result = await geminiMusicAdapter.run({ kind: 'music', prompt: 'Quiet piano', seconds: 30 }, ctx);

    expect(calls[0].url).toBe('https://gemini.test/v1beta/interactions');
    expect(JSON.parse(calls[0].init.body ?? '{}')).toMatchObject({
      model: 'lyria-3-clip-preview', input: 'Quiet piano',
    });
    expect(result.audio?.mime).toBe('audio/mpeg');
    expect(Array.from(result.audio?.bytes ?? [])).toEqual([1, 2, 3]);
  });

  it('downloads the generated video without forwarding the API key to a media origin', async () => {
    const calls: Parameters<FetchLike>[] = [];
    const ctx = context('gemini', async (url, init) => {
      calls.push([url, init]);
      if (init.method === 'POST') {
        return new Response(JSON.stringify({
          done: true,
          response: { generateVideoResponse: { generatedSamples: [{
            video: { uri: 'https://generativelanguage.googleapis.com/v1beta/files/video:download' },
          }] } },
        }));
      }
      if (url.includes('googleapis.com')) {
        return Response.redirect('https://video.googleusercontent.com/sample.mp4');
      }
      return new Response(new Uint8Array([1, 2, 3]));
    });
    ctx.provider = { ...ctx.provider, baseUrl: 'https://generativelanguage.googleapis.com/v1beta' };
    ctx.offering = { ...ctx.offering, model: 'veo-3.1-fast-generate-preview' };

    const result = await geminiVideoAdapter.run({
      kind: 'video', prompt: 'A boat on a quiet sea', aspect: '16:9', seconds: 4,
    }, ctx);

    expect(calls[0][0]).toContain('veo-3.1-fast-generate-preview:predictLongRunning');
    expect(calls[1][1].headers['x-goog-api-key']).toBe('secret-key');
    expect(calls[2][1].headers['x-goog-api-key']).toBeUndefined();
    expect(result.binary?.mime).toBe('video/mp4');
    expect(Array.from(result.binary?.bytes ?? [])).toEqual([1, 2, 3]);
  });
});

describe('Gemini adapter (generateContent)', () => {
  it('posts to the model endpoint with the API key header', async () => {
    const { fn, calls } = fakeFetch(
      200,
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: 'Hi ' }, { text: 'there' }] }, finishReason: 'STOP' }],
        usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 4 },
      }),
    );

    const result = await geminiAdapter.run(REQUEST, context('gemini', fn));

    expect(result.text).toBe('Hi there');
    expect(result.usage).toMatchObject({ inputTokens: 9, outputTokens: 4 });

    const [{ url, init }] = calls;
    expect(url).toBe('https://gemini.test/v1beta/models/gemini-test:generateContent');
    expect(init.headers['x-goog-api-key']).toBe('secret-key');
    const body = JSON.parse(init.body ?? '{}');
    expect(body.systemInstruction.parts[0].text).toBe('You are a bot.');
    expect(body.contents[0]).toEqual({ role: 'user', parts: [{ text: 'Say hi' }] });
    expect(body.generationConfig.maxOutputTokens).toBe(256);
    expect(body.generationConfig.temperature).toBe(0.3);
  });

  it('requests JSON mime type and skips thinking parts', async () => {
    const { fn, calls } = fakeFetch(
      200,
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: 'thinking...', thought: true }, { text: '{"a":1}' }] } }],
      }),
    );
    const result = await geminiAdapter.run({ ...REQUEST, json: true }, context('gemini', fn));
    expect(result.text).toBe('{"a":1}');
    expect(JSON.parse(calls[0].init.body ?? '{}').generationConfig.responseMimeType).toBe('application/json');
  });

  it('maps blocking and auth failures', async () => {
    const blocked = fakeFetch(200, JSON.stringify({ promptFeedback: { blockReason: 'SAFETY' } }));
    await expect(geminiAdapter.run(REQUEST, context('gemini', blocked.fn))).rejects.toMatchObject({
      code: 'content_policy',
    });

    const unauthorized = fakeFetch(401, JSON.stringify({ error: { message: 'API key not valid' } }));
    await expect(geminiAdapter.run(REQUEST, context('gemini', unauthorized.fn))).rejects.toMatchObject({
      code: 'auth',
    });
  });

  it('returns an empty string when there are no candidates', () => {
    expect(extractGeminiText({ candidates: [] })).toBe('');
    expect(extractGeminiText({})).toBe('');
  });
});

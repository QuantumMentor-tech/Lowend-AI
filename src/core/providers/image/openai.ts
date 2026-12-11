// OpenAI Images. Endpoint: POST {base}/images/generations.
// https://platform.openai.com/docs/api-reference/images
import type { ProviderAdapter, ProviderRequest } from '../types';
import { ProviderError, httpError } from '../errors';

const SIZES: Record<string, string> = {
  '16:9': '1536x1024',
  '9:16': '1024x1536',
  '1:1': '1024x1024',
};

function decode(base64: string): Uint8Array {
  const bufferCtor = (globalThis as { Buffer?: { from: (s: string, enc: string) => Uint8Array } }).Buffer;
  if (bufferCtor) return new Uint8Array(bufferCtor.from(base64, 'base64'));
  const atobFn = (globalThis as { atob?: (s: string) => string }).atob;
  if (!atobFn) throw new Error('no base64 decoder');
  const binary = atobFn(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

interface ImagesResponse {
  data?: { b64_json?: string; url?: string; revised_prompt?: string }[];
  error?: { message?: string; code?: string };
}

export const openAiImagesAdapter: ProviderAdapter = {
  api: 'openai-images',
  kind: 'image',
  async run(request: ProviderRequest, ctx) {
    if (request.kind !== 'image') {
      throw new ProviderError({
        code: 'unsupported',
        provider: ctx.offering.provider,
        message: 'This adapter only handles image requests.',
      });
    }
    const res = await ctx.fetch(`${ctx.provider.baseUrl}/images/generations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ctx.apiKey}`,
      },
      body: JSON.stringify({
        model: ctx.offering.model,
        prompt: request.prompt,
        n: Math.max(1, request.count ?? 1),
        size: SIZES[request.aspect ?? '16:9'] ?? SIZES['16:9'],
      }),
      signal: ctx.signal,
    });
    const body = await res.text();
    if (!res.ok) throw httpError(ctx.offering.provider, res.status, body);

    let json: ImagesResponse;
    try {
      json = JSON.parse(body) as ImagesResponse;
    } catch {
      throw new ProviderError({
        code: 'server',
        provider: ctx.offering.provider,
        status: res.status,
        message: `${ctx.offering.provider} returned a non-JSON body.`,
        detail: body.slice(0, 200),
      });
    }
    if (json.error?.message) {
      throw new ProviderError({ code: 'bad_request', provider: ctx.offering.provider, message: json.error.message });
    }
    const item = json.data?.[0];
    if (!item) {
      throw new ProviderError({
        code: 'bad_request',
        provider: ctx.offering.provider,
        message: 'No image came back for this prompt.',
        retryable: false,
      });
    }
    if (item.b64_json) {
      return {
        binary: { bytes: decode(item.b64_json), mime: 'image/png' },
        asset: {
          mime: 'image/png',
          meta: { license: 'AI generated — provider terms', sourceUrl: null, reuseAllowed: true },
        },
        usage: { units: request.count ?? 1, unit: 'image' },
      };
    }
    if (!item.url) {
      throw new ProviderError({
        code: 'server',
        provider: ctx.offering.provider,
        message: 'The image response had neither data nor a URL.',
      });
    }
    return {
      asset: { uri: item.url, mime: 'image/png', meta: { sourceUrl: item.url } },
      usage: { units: request.count ?? 1, unit: 'image' },
    };
  },
};

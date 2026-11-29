// Cloud still-image providers. The endpoint path lives in the catalog so a
// provider can move it without a code change.
import type { ProviderAdapter } from '../types';
import { ProviderError, httpError } from '../errors';

const ASPECT_SIZES: Record<string, string> = {
  '16:9': '1280x720',
  '9:16': '720x1280',
  '1:1': '1024x1024',
};

const FAL_SIZES: Record<string, string> = {
  '16:9': 'landscape_16_9',
  '9:16': 'portrait_16_9',
  '1:1': 'square_hd',
};

function base64ToBytes(base64: string): Uint8Array {
  const atobFn = (globalThis as { atob?: (s: string) => string }).atob;
  if (typeof atobFn === 'function') {
    const binary = atobFn(base64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  }
  const bufferCtor = (globalThis as { Buffer?: { from: (s: string, enc: string) => Uint8Array } }).Buffer;
  if (bufferCtor) return new Uint8Array(bufferCtor.from(base64, 'base64'));
  throw new Error('no base64 decoder available');
}

function bytesToBase64(bytes: Uint8Array): string {
  const bufferCtor = (globalThis as { Buffer?: { from: (b: Uint8Array) => { toString: (enc: string) => string } } })
    .Buffer;
  if (bufferCtor) return bufferCtor.from(bytes).toString('base64');
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  const btoaFn = (globalThis as { btoa?: (s: string) => string }).btoa;
  if (!btoaFn) throw new Error('no base64 encoder available');
  return btoaFn(binary);
}

function dataUrls(references?: { bytes: Uint8Array; mime: string }[]): string[] {
  return (references ?? []).map((ref) => 'data:' + ref.mime + ';base64,' + bytesToBase64(ref.bytes));
}

async function fetchImageBytes(
  ctx: Parameters<ProviderAdapter['run']>[1],
  url: string,
): Promise<{ bytes: Uint8Array; mime: string }> {
  const res = await ctx.fetch(url, { method: 'GET', headers: {}, signal: ctx.signal });
  if (!res.ok) throw httpError(ctx.offering.provider, res.status, 'could not download the generated image');
  if (!res.arrayBuffer) {
    throw new ProviderError({
      code: 'unsupported',
      provider: ctx.offering.provider,
      message: 'The HTTP client cannot download binary data',
      retryable: false,
    });
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  return { bytes, mime: 'image/png' };
}

/**
 * OpenRouter images router (catalog path defaults to /images/generations).
 * Accepts either b64_json (OpenAI style) or a URL in data[0].
 */
export const openRouterImageAdapter: ProviderAdapter = {
  api: 'openrouter-images',
  kind: 'image',
  async run(request, ctx) {
    if (request.kind !== 'image') {
      throw new ProviderError({ code: 'unsupported', provider: 'openrouter', message: 'Image adapter only' });
    }
    const endpoint = ctx.offering.endpoint ?? '/images/generations';
    const res = await ctx.fetch(ctx.provider.baseUrl + endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ctx.apiKey },
      body: JSON.stringify({
        model: ctx.offering.model,
        prompt: request.prompt,
        n: Math.max(1, request.count ?? 1),
        size: ASPECT_SIZES[request.aspect ?? '16:9'] ?? '1024x1024',
        response_format: 'b64_json',
        // Only sent when the catalog says this model accepts reference images.
        ...(ctx.offering.capabilities.reference && request.references?.length
          ? { input_images: dataUrls(request.references) }
          : {}),
      }),
      signal: ctx.signal,
    });
    const body = await res.text();
    if (!res.ok) throw httpError('openrouter', res.status, body);

    let json: { data?: { b64_json?: string; url?: string }[] };
    try {
      json = JSON.parse(body);
    } catch {
      throw new ProviderError({ code: 'server', provider: 'openrouter', message: 'OpenRouter returned non-JSON' });
    }
    const first = json.data?.[0];
    let bytes: Uint8Array;
    let mime = 'image/png';
    if (first?.b64_json) {
      bytes = base64ToBytes(first.b64_json);
    } else if (first?.url) {
      const downloaded = await fetchImageBytes(ctx, first.url);
      bytes = downloaded.bytes;
      mime = downloaded.mime;
    } else {
      throw new ProviderError({
        code: 'bad_request',
        provider: 'openrouter',
        message: 'No image came back for this prompt',
        retryable: false,
      });
    }
    return {
      binary: { bytes, mime },
      asset: {
        mime,
        meta: {
          license: 'AI generated — OpenRouter model terms',
          licenseUrl: 'https://openrouter.ai/terms',
          sourceUrl: null,
          width: null,
          height: null,
          reuseAllowed: true,
        },
      },
      usage: { units: request.count ?? 1, unit: 'image' },
    };
  },
};

/** fal.ai synchronous inference: POST {baseUrl}/{model} with an Authorization: Key header. */
export const falImageAdapter: ProviderAdapter = {
  api: 'fal-images',
  kind: 'image',
  async run(request, ctx) {
    if (request.kind !== 'image') {
      throw new ProviderError({ code: 'unsupported', provider: 'fal', message: 'Image adapter only' });
    }
    const res = await ctx.fetch(ctx.provider.baseUrl + '/' + ctx.offering.model, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Key ' + ctx.apiKey },
      body: JSON.stringify({
        prompt: request.prompt,
        num_images: Math.max(1, request.count ?? 1),
        image_size: FAL_SIZES[request.aspect ?? '16:9'] ?? 'landscape_16_9',
        enable_safety_checker: true,
        // Only sent when the catalog says this model accepts reference images.
        ...(ctx.offering.capabilities.reference && request.references?.length
          ? { image_urls: dataUrls(request.references) }
          : {}),
      }),
      signal: ctx.signal,
    });
    const body = await res.text();
    if (!res.ok) throw httpError('fal', res.status, body);

    let json: {
      images?: { url?: string }[];
      image?: { url?: string };
      data?: { url?: string; b64_json?: string }[];
    };
    try {
      json = JSON.parse(body);
    } catch {
      throw new ProviderError({ code: 'server', provider: 'fal', message: 'fal.ai returned non-JSON' });
    }
    const url = json.images?.[0]?.url ?? json.image?.url ?? json.data?.[0]?.url;
    const b64 = json.data?.[0]?.b64_json;
    let bytes: Uint8Array;
    let mime = 'image/png';
    if (b64) {
      bytes = base64ToBytes(b64);
    } else if (url) {
      const downloaded = await fetchImageBytes(ctx, url);
      bytes = downloaded.bytes;
      mime = downloaded.mime;
    } else {
      throw new ProviderError({
        code: 'bad_request',
        provider: 'fal',
        message: 'No image came back for this prompt',
        retryable: false,
      });
    }
    return {
      binary: { bytes, mime },
      asset: {
        mime,
        meta: {
          license: 'AI generated — fal.ai model terms',
          licenseUrl: 'https://fal.ai/terms',
          sourceUrl: url ?? null,
          width: null,
          height: null,
          reuseAllowed: true,
        },
      },
      usage: { units: request.count ?? 1, unit: 'image' },
    };
  },
};

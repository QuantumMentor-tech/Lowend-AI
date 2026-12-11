// Gemini image generation (Nano Banana style). Uses generateContent with the
// IMAGE response modality; inlineData parts carry the bytes.
// https://ai.google.dev/gemini-api/docs/image-generation
import type { ProviderAdapter, ProviderRequest } from '../types';
import { ProviderError, httpError } from '../errors';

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

interface GeminiImageResponse {
  candidates?: {
    content?: { parts?: { text?: string; inlineData?: { mimeType?: string; data?: string } }[] };
    finishReason?: string;
  }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  error?: { message?: string; status?: string; code?: number };
}

export const geminiImageAdapter: ProviderAdapter = {
  api: 'gemini-image',
  kind: 'image',
  async run(request: ProviderRequest, ctx) {
    if (request.kind !== 'image') {
      throw new ProviderError({
        code: 'unsupported',
        provider: ctx.offering.provider,
        message: 'This adapter only handles image requests.',
      });
    }
    const url = `${ctx.provider.baseUrl}/models/${encodeURIComponent(ctx.offering.model)}:generateContent`;
    const res = await ctx.fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': ctx.apiKey },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: request.prompt }] }],
        generationConfig: { responseModalities: ['IMAGE'] },
      }),
      signal: ctx.signal,
    });
    const body = await res.text();
    if (!res.ok) throw httpError(ctx.offering.provider, res.status, body);

    let json: GeminiImageResponse;
    try {
      json = JSON.parse(body) as GeminiImageResponse;
    } catch {
      throw new ProviderError({
        code: 'server',
        provider: ctx.offering.provider,
        status: res.status,
        message: 'Gemini returned a non-JSON body.',
        detail: body.slice(0, 200),
      });
    }
    if (json.error?.message) {
      throw new ProviderError({ code: 'bad_request', provider: ctx.offering.provider, message: json.error.message });
    }
    const parts = json.candidates?.[0]?.content?.parts ?? [];
    const inline = parts.find((part) => part.inlineData?.data);
    if (!inline?.inlineData?.data) {
      throw new ProviderError({
        code: 'bad_request',
        provider: ctx.offering.provider,
        message: 'Gemini returned no image for this prompt.',
        retryable: false,
      });
    }
    const mime = inline.inlineData.mimeType || 'image/png';
    return {
      binary: { bytes: decode(inline.inlineData.data), mime },
      asset: { mime, meta: { license: 'AI generated — provider terms', sourceUrl: null, reuseAllowed: true } },
      usage: { units: 1, unit: 'image' },
    };
  },
};

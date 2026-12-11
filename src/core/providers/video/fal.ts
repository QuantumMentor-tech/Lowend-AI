// fal.ai generic run endpoint for video and image models. The catalog model is
// the model path (for example fal-ai/veo3), so Kling, Veo and other models route
// through the same adapter when the catalog lists them.
// https://fal.ai/docs/model-endpoints/queue
import type { ProviderAdapter, ProviderRequest } from '../types';
import { ProviderError, httpError } from '../errors';

interface FalVideoResponse {
  video?: { url?: string; content_type?: string; duration?: number };
  videos?: { url?: string; content_type?: string; duration?: number }[];
  request_id?: string;
  detail?: string | { message?: string }[];
}

export const falVideoAdapter: ProviderAdapter = {
  api: 'fal-video',
  kind: 'video',
  async run(request: ProviderRequest, ctx) {
    if (request.kind !== 'video') {
      throw new ProviderError({
        code: 'unsupported',
        provider: ctx.offering.provider,
        message: 'This adapter only handles video requests.',
      });
    }
    const res = await ctx.fetch(`${ctx.provider.baseUrl}/${ctx.offering.model}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Key ${ctx.apiKey}` },
      body: JSON.stringify({
        prompt: request.prompt,
        duration: Math.max(1, Math.round(request.seconds)),
        ...(request.aspect ? { aspect_ratio: request.aspect } : {}),
      }),
      signal: ctx.signal,
    });
    const body = await res.text();
    if (!res.ok) throw httpError(ctx.offering.provider, res.status, body);

    let json: FalVideoResponse;
    try {
      json = JSON.parse(body) as FalVideoResponse;
    } catch {
      throw new ProviderError({
        code: 'server',
        provider: ctx.offering.provider,
        status: res.status,
        message: 'fal.ai returned a non-JSON body.',
        detail: body.slice(0, 200),
      });
    }
    const clip = json.video ?? json.videos?.[0];
    if (!clip?.url) {
      const detail = typeof json.detail === 'string' ? json.detail : json.detail?.[0]?.message;
      throw new ProviderError({
        code: detail ? 'bad_request' : 'server',
        provider: ctx.offering.provider,
        message: detail || 'No video came back for this prompt.',
        retryable: false,
      });
    }
    const mime = clip.content_type || 'video/mp4';
    return {
      asset: {
        uri: clip.url,
        mime,
        durationSec: clip.duration ?? request.seconds,
        meta: { sourceUrl: clip.url, license: 'AI generated — provider terms', reuseAllowed: true },
      },
      usage: { units: Math.max(1, Math.round(request.seconds)), unit: 'video_second' },
    };
  },
};

import { setTimeout as wait } from 'node:timers/promises';
import { ProviderError, httpError } from '../errors';
import type { ImageReference, ProviderAdapter, ProviderCallContext } from '../types';

interface Operation {
  name?: string;
  done?: boolean;
  response?: { generateVideoResponse?: { generatedSamples?: { video?: { uri?: string } }[] } };
}

function allowedGoogleHost(url: URL): boolean {
  return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
    (url.hostname.endsWith('.googleapis.com') || url.hostname.endsWith('.googleusercontent.com'));
}

async function downloadVideo(uri: string, ctx: ProviderCallContext): Promise<Uint8Array> {
  let url = new URL(uri);
  for (let hop = 0; hop < 4 && allowedGoogleHost(url); hop += 1) {
    const headers: Record<string, string> = url.origin === new URL(ctx.provider.baseUrl).origin
      ? { 'x-goog-api-key': ctx.apiKey } : {};
    const response = await ctx.fetch(url.href, { method: 'GET', headers, redirect: 'manual', signal: ctx.signal });
    if (response.ok && response.arrayBuffer) return new Uint8Array(await response.arrayBuffer());
    const next = response.headers?.get('location');
    if (!next || response.status < 300 || response.status >= 400) break;
    url = new URL(next, url);
  }
  throw new Error('Google did not provide a downloadable video.');
}

export const geminiVideoAdapter: ProviderAdapter = {
  api: 'gemini-video',
  kind: 'video',
  async run(request, ctx) {
    if (request.kind !== 'video') throw new Error('Veo requires a video request.');
    const base = ctx.provider.baseUrl.replace(/\/$/, '');
    const headers = { 'Content-Type': 'application/json', 'x-goog-api-key': ctx.apiKey };
    const seconds = request.seconds <= 4 ? 4 : request.seconds <= 6 ? 6 : 8;
    const started = await ctx.fetch(`${base}/models/${encodeURIComponent(ctx.offering.model)}:predictLongRunning`, {
      method: 'POST', headers, signal: ctx.signal,
      body: JSON.stringify({ instances: [{ prompt: request.prompt }], parameters: {
        aspectRatio: request.aspect === '9:16' ? '9:16' : '16:9', resolution: '720p', durationSeconds: seconds,
      } }),
    });
    const initial = await started.text();
    if (!started.ok) throw httpError(ctx.offering.provider, started.status, initial);
    try {
      let operation = JSON.parse(initial) as Operation;
      const name = operation.name;
      if (!operation.done && !/^models\/[A-Za-z0-9_.-]+\/operations\/[A-Za-z0-9_.-]+$/.test(name ?? '')) {
        throw new Error('Google returned an invalid operation identifier.');
      }
      while (!operation.done) {
        await wait(6000, undefined, { signal: ctx.signal });
        const status = await ctx.fetch(`${base}/${name}`, { method: 'GET', headers, signal: ctx.signal });
        if (!status.ok) throw new Error(`Google could not check the video operation (HTTP ${status.status}).`);
        operation = JSON.parse(await status.text()) as Operation;
      }
      const uri = operation.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri;
      if (!uri) throw new Error('Google completed the operation without returning a video.');
      const bytes = await downloadVideo(uri, ctx);
      return { binary: { bytes, mime: 'video/mp4' }, asset: { durationSec: seconds }, usage: { units: seconds, unit: 'seconds' } };
    } catch (error) {
      throw new ProviderError({ code: 'server', provider: ctx.offering.provider,
        message: error instanceof Error ? error.message : 'The Google video operation failed.', retryable: false });
    }
  },
};

export const geminiOmniVideoAdapter: ProviderAdapter = {
  api: 'gemini-omni-video',
  kind: 'video',
  async run(request, ctx) {
    if (request.kind !== 'video') throw new Error('Gemini Omni requires a video request.');
    const frames = [request.firstFrame, request.lastFrame].filter((frame): frame is ImageReference => Boolean(frame));
    const references = [...frames, ...(request.references ?? [])];
    if (references.length > 6) {
      throw new ProviderError({
        code: 'bad_request', provider: 'gemini', message: 'Gemini Omni accepts up to six images per shot, including keyframes.',
      });
    }
    const seconds = Math.max(3, Math.min(request.lastFrame ? 10 : 15, Math.round(request.seconds)));
    const frameInstruction = request.lastFrame
      ? 'Begin exactly at Image 1 and end at Image 2.'
      : request.firstFrame ? 'Use Image 1 as the opening composition and animate the action within it.' : '';
    const response = await ctx.fetch(`${ctx.provider.baseUrl}/interactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': ctx.apiKey, 'Api-Revision': '2026-05-20' },
      body: JSON.stringify({
        model: ctx.offering.model,
        store: false,
        input: [
          ...references.map(({ bytes, mime }) => ({ type: 'image', data: Buffer.from(bytes).toString('base64'), mime_type: mime })),
          { type: 'text', text: [frameInstruction, request.prompt].filter(Boolean).join('\n') },
        ],
        response_format: {
          type: 'video', duration: `${seconds}s`, resolution: '720p',
          aspect_ratio: request.aspect === '9:16' ? '9:16' : '16:9',
        },
      }),
      signal: ctx.signal,
    });
    const body = await response.text();
    if (!response.ok) throw httpError('gemini', response.status, body);
    const result = JSON.parse(body) as {
      steps?: { type: string; content?: { type: string; data?: string; uri?: string }[] }[];
    };
    const clip = result.steps?.filter((step) => step.type === 'model_output')
      .flatMap((step) => step.content ?? []).find((part) => part.type === 'video' && (part.data || part.uri));
    const bytes = clip?.data ? Buffer.from(clip.data, 'base64') : clip?.uri ? await downloadVideo(clip.uri, ctx) : null;
    if (!bytes?.byteLength) {
      throw new ProviderError({ code: 'server', provider: 'gemini', message: 'Gemini Omni returned no video.', retryable: false });
    }
    return { binary: { bytes, mime: 'video/mp4' }, asset: { durationSec: seconds }, usage: { units: seconds, unit: 'seconds' } };
  },
};

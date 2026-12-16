import { httpError, ProviderError } from '../errors';
import type { ProviderAdapter } from '../types';

export const geminiMusicAdapter: ProviderAdapter = {
  api: 'gemini-music',
  kind: 'music',
  async run(request, ctx) {
    if (request.kind !== 'music') throw new Error('Lyria requires a music request.');
    const response = await ctx.fetch(`${ctx.provider.baseUrl}/interactions`, {
      method: 'POST', signal: ctx.signal,
      headers: { 'Content-Type': 'application/json', 'Api-Revision': '2026-05-20', 'x-goog-api-key': ctx.apiKey },
      body: JSON.stringify({ model: ctx.offering.model, input: request.prompt }),
    });
    const body = await response.text();
    if (!response.ok) throw httpError(ctx.offering.provider, response.status, body);
    const result = JSON.parse(body) as { steps?: Array<{ type: string; content?: Array<{ type: string; data?: string }> }> };
    const audio = result.steps?.find((step) => step.type === 'model_output' && step.content?.some((part) => part.type === 'audio' && part.data))
      ?.content?.find((part) => part.type === 'audio' && part.data);
    if (!audio?.data) throw new ProviderError({ code: 'server', provider: ctx.offering.provider, message: 'Lyria returned no audio.', retryable: false });
    return { audio: { bytes: Buffer.from(audio.data, 'base64'), mime: 'audio/mpeg' }, usage: { units: 1, unit: 'request' } };
  },
};

export const elevenLabsSfxAdapter: ProviderAdapter = {
  api: 'elevenlabs-sfx',
  kind: 'sfx',
  async run(request, ctx) {
    if (request.kind !== 'sfx') throw new Error('ElevenLabs requires a sound effect request.');
    const response = await ctx.fetch(`${ctx.provider.baseUrl}/sound-generation?output_format=mp3_44100_128`, {
      method: 'POST', signal: ctx.signal,
      headers: { 'Content-Type': 'application/json', 'xi-api-key': ctx.apiKey },
      body: JSON.stringify({ text: request.prompt, model_id: ctx.offering.model }),
    });
    if (!response.ok) throw httpError(ctx.offering.provider, response.status, await response.text());
    if (!response.arrayBuffer) throw new Error('ElevenLabs returned no audio.');
    return { audio: { bytes: new Uint8Array(await response.arrayBuffer()), mime: 'audio/mpeg' }, usage: { units: 1, unit: 'request' } };
  },
};

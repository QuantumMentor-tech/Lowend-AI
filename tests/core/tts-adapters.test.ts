import { describe, expect, it, vi } from 'vitest';
import {
  edgeAdapter,
  elevenLabsTtsAdapter,
  geminiTtsAdapter,
  geminiInteractionsTtsAdapter,
  openAiTtsAdapter,
} from '../../src/core/providers/tts/adapters';
import { pcmToWav } from '../../src/core/audio/wav';
import { availableOfferings } from '../../src/core/providers/catalog';
import type { FetchLike, ProviderCallContext } from '../../src/core/providers/types';
import type { Catalog } from '../../src/shared/providers';

const CATALOG: Catalog = {
  version: 1,
  currency: 'USD',
  updatedAt: '',
  providers: {
    edge: {
      label: 'Edge',
      baseUrl: 'https://edge.test',
      api: 'edge-tts',
      auth: 'bearer',
      enabled: true,
      requiresKey: false,
    },
    openai: { label: 'OpenAI', baseUrl: 'https://openai.test/v1', api: 'openai-tts', auth: 'bearer', enabled: true },
    elevenlabs: {
      label: 'ElevenLabs',
      baseUrl: 'https://el.test/v1',
      api: 'elevenlabs-tts',
      auth: 'xi-api-key',
      enabled: true,
    },
    gemini: {
      label: 'Gemini',
      baseUrl: 'https://gem.test/v1beta',
      api: 'gemini-tts',
      auth: 'x-goog-api-key',
      enabled: true,
    },
  },
  offerings: [
    {
      id: 'edge/read',
      kind: 'tts',
      provider: 'edge',
      model: 'edge-read-aloud',
      label: 'Edge',
      enabled: true,
      pricing: { unit: 'tts_1k_chars', perUnit: 0 },
      capabilities: { kind: 'tts' },
    },
    {
      id: 'openai/tts',
      kind: 'tts',
      provider: 'openai',
      model: 'gpt-4o-mini-tts',
      label: 'OpenAI',
      enabled: true,
      pricing: { unit: 'tts_1k_chars', perUnit: 0.015 },
      capabilities: { kind: 'tts' },
    },
    {
      id: 'elevenlabs/v2',
      kind: 'tts',
      provider: 'elevenlabs',
      model: 'eleven_multilingual_v2',
      label: 'EL',
      enabled: true,
      pricing: { unit: 'tts_1k_chars', perUnit: 0.15 },
      capabilities: { kind: 'tts' },
    },
    {
      id: 'gemini/tts',
      kind: 'tts',
      provider: 'gemini',
      model: 'gemini-tts',
      label: 'Gem',
      enabled: true,
      pricing: { unit: 'tts_1k_chars', perUnit: 0.02 },
      capabilities: { kind: 'tts' },
    },
  ],
};

function wav(seconds = 1): Uint8Array {
  return pcmToWav(new Uint8Array(Math.round(seconds * 24000) * 2), 24000, 1, 16);
}

function context(provider: keyof typeof CATALOG.providers, fetch: FetchLike): ProviderCallContext {
  return {
    offering: CATALOG.offerings.find((o) => o.provider === provider)!,
    provider: CATALOG.providers[provider],
    apiKey: 'secret',
    signal: new AbortController().signal,
    fetch,
    now: () => 1000,
    requestId: 'r1',
    meta: { projectId: 'p' },
  };
}

function audioFetch(status: number, bytes: Uint8Array) {
  const calls: { url: string; init: { headers: Record<string, string>; body?: string } }[] = [];
  const fn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: status < 400,
      status,
      text: async () => '{"error":{"message":"nope"}}',
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    };
  };
  return { fn, calls };
}

const TTS = { kind: 'tts' as const, text: 'Hello there, this is a test line.', voice: 'v1', speed: 1.4 };

describe('Edge adapter (free online engine)', () => {
  it('delegates to the injected synth and clamps speed', async () => {
    const synthesize = vi.fn(async () => ({ bytes: wav(1), mime: 'audio/mpeg' }));
    const adapter = edgeAdapter({ synthesize });
    const result = await adapter.run(
      TTS,
      context('edge', async () => ({ ok: true, status: 200, text: async () => '' })),
    );

    expect(synthesize).toHaveBeenCalledWith({ text: TTS.text, voice: 'v1', speed: 1.4 });
    expect(result.audio?.mime).toBe('audio/mpeg');
    expect(result.usage.units).toBe(TTS.text.length);

    await adapter.run(
      { ...TTS, speed: 9 },
      context('edge', async () => ({ ok: true, status: 200, text: async () => '' })),
    );
    expect(synthesize).toHaveBeenLastCalledWith({ text: TTS.text, voice: 'v1', speed: 2 });
  });

  it('turns engine errors into a retryable provider error', async () => {
    const adapter = edgeAdapter({
      synthesize: async () => {
        throw new Error('socket closed');
      },
    });
    await expect(
      adapter.run(
        TTS,
        context('edge', async () => ({ ok: true, status: 200, text: async () => '' })),
      ),
    ).rejects.toMatchObject({ code: 'network', retryable: true });
  });

  it('requires a voice', async () => {
    const adapter = edgeAdapter({ synthesize: async () => ({ bytes: wav(), mime: 'audio/mpeg' }) });
    await expect(
      adapter.run(
        { ...TTS, voice: '' },
        context('edge', async () => ({ ok: true, status: 200, text: async () => '' })),
      ),
    ).rejects.toMatchObject({ code: 'bad_request' });
  });

  it('is usable without an API key', () => {
    const usable = availableOfferings(CATALOG, 'tts', {
      hasKey: (provider) => provider === 'openai',
      providerEnabled: () => true,
    });
    expect(usable.map((o) => o.id)).toEqual(['edge/read', 'openai/tts']);
  });
});

describe('cloud TTS adapters', () => {
  it('OpenAI posts a speech request and returns WAV', async () => {
    const { fn, calls } = audioFetch(200, wav(1.5));
    const result = await openAiTtsAdapter.run(TTS, context('openai', fn));

    expect(result.audio?.mime).toBe('audio/wav');
    expect(calls[0].url).toBe('https://openai.test/v1/audio/speech');
    expect(calls[0].init.headers.Authorization).toBe('Bearer secret');
    const body = JSON.parse(calls[0].init.body ?? '{}');
    expect(body).toMatchObject({
      model: 'gpt-4o-mini-tts',
      input: TTS.text,
      voice: 'v1',
      response_format: 'wav',
      speed: 1.4,
    });
  });

  it('ElevenLabs targets the voice id and sends the xi-api-key header', async () => {
    const { fn, calls } = audioFetch(200, new Uint8Array([0xff, 0xfb, 0x90, 0x64, 0, 0]));
    const result = await elevenLabsTtsAdapter.run(TTS, context('elevenlabs', fn));

    expect(result.audio?.mime).toBe('audio/mpeg');
    expect(calls[0].url).toContain('/text-to-speech/v1');
    expect(calls[0].url).toContain('output_format=mp3_44100_128');
    expect(calls[0].init.headers['xi-api-key']).toBe('secret');
    expect(JSON.parse(calls[0].init.body ?? '{}').model_id).toBe('eleven_multilingual_v2');
  });

  it('Gemini asks for AUDIO and wraps PCM in a WAV container', async () => {
    const pcm = new Uint8Array(24000 * 2); // 1 second of 24 kHz 16-bit PCM
    const base64 = Buffer.from(pcm).toString('base64');
    const calls: { url: string; body: string }[] = [];
    const fn: FetchLike = async (url, init) => {
      calls.push({ url, body: init.body ?? '' });
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            candidates: [
              { content: { parts: [{ inlineData: { data: base64, mimeType: 'audio/L16;codec=pcm;rate=24000' } }] } },
            ],
          }),
      };
    };

    const result = await geminiTtsAdapter.run(TTS, context('gemini', fn));
    expect(result.audio?.mime).toBe('audio/wav');
    const body = JSON.parse(calls[0].body);
    expect(body.generationConfig.responseModalities).toEqual(['AUDIO']);
    expect(body.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe('v1');
  });

  it('uses the Interactions speech endpoint and preserves the WAV returned by Gemini 3.8', async () => {
    const wave = wav();
    const fn: FetchLike = async (url, init) => {
      expect(url).toMatch(/\/interactions$/);
      expect(JSON.parse(init.body ?? '')).toMatchObject({
        input: [{ type: 'user_input', content: [{ type: 'text', text: TTS.text }] }],
        response_format: { type: 'audio' },
        generation_config: { speech_config: [{ voice: TTS.voice }] },
      });
      return Response.json({
        steps: [{ type: 'model_output', content: [{ type: 'audio', data: Buffer.from(wave).toString('base64') }] }],
      });
    };
    const result = await geminiInteractionsTtsAdapter.run(TTS, context('gemini', fn));
    expect(result.audio).toEqual({ bytes: new Uint8Array(wave), mime: 'audio/wav' });
  });

  it('normalises cloud failures', async () => {
    const { fn } = audioFetch(401, wav());
    await expect(openAiTtsAdapter.run(TTS, context('openai', fn))).rejects.toMatchObject({ code: 'auth' });
  });
});

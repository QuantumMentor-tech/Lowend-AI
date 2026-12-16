// TTS adapters. Cloud providers return raw audio bytes; free/local engines are
// injected synthesizers so the app can run without a key and tests need no
// network, model or binary.
import type { ProviderAdapter, ProviderRequest } from '../types';
import { ProviderError, httpError } from '../errors';
import { pcmToWav } from '../../audio/wav';
import { guessAudioMime } from '../../audio';

type VoiceRequest = Extract<ProviderRequest, { kind: 'tts' }>;

function requireVoice(request: VoiceRequest): string {
  const voice = (request.voice ?? '').trim();
  if (!voice) {
    throw new ProviderError({
      code: 'bad_request',
      provider: 'tts',
      message: 'No voice selected for this line',
      retryable: false,
    });
  }
  return voice;
}

function clampSpeed(speed: number | undefined): number {
  const value = typeof speed === 'number' && Number.isFinite(speed) ? speed : 1;
  return Math.min(2, Math.max(0.5, value));
}

function base64ToBytes(base64: string): Uint8Array {
  const globalAtob = (globalThis as { atob?: (s: string) => string }).atob;
  if (typeof globalAtob === 'function') {
    const binary = globalAtob(base64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  }
  const bufferCtor = (globalThis as { Buffer?: { from: (s: string, enc: string) => Uint8Array } }).Buffer;
  if (bufferCtor) return new Uint8Array(bufferCtor.from(base64, 'base64'));
  throw new Error('no base64 decoder available');
}

async function readAudio(
  res: { ok: boolean; status: number; text(): Promise<string>; arrayBuffer?: () => Promise<ArrayBuffer> },
  provider: string,
  fallbackMime: string,
): Promise<{ bytes: Uint8Array; mime: string }> {
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw httpError(provider, res.status, body);
  }
  if (!res.arrayBuffer) {
    throw new ProviderError({
      code: 'unsupported',
      provider,
      message: 'The HTTP client did not provide binary data for this TTS call',
      retryable: false,
    });
  }
  const buffer = await res.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const mime = guessAudioMime(bytes);
  return { bytes, mime: mime === 'application/octet-stream' ? fallbackMime : mime };
}

/** An injected speech engine (Edge, local Kokoro, tests). */
export interface SpeechSynth {
  synthesize(input: { text: string; voice: string; speed: number }): Promise<{ bytes: Uint8Array; mime: string }>;
}

function injectedAdapter(api: string, label: string, synth: SpeechSynth): ProviderAdapter {
  return {
    api,
    kind: 'tts',
    async run(request, _ctx) {
      if (request.kind !== 'tts') {
        throw new ProviderError({ code: 'unsupported', provider: label, message: 'TTS adapter only handles TTS' });
      }
      const voice = requireVoice(request);
      try {
        const out = await synth.synthesize({ text: request.text, voice, speed: clampSpeed(request.speed) });
        return {
          audio: out,
          usage: { units: request.text.length, unit: 'chars' },
        };
      } catch (err) {
        if (err instanceof ProviderError) throw err;
        // Local/WS engines fail transiently often enough to be retried.
        throw new ProviderError({
          code: 'network',
          provider: label,
          message: `${label} synthesis failed: ${err instanceof Error ? err.message : String(err)}`,
          retryable: true,
        });
      }
    },
  };
}

export function edgeAdapter(synth: SpeechSynth): ProviderAdapter {
  return injectedAdapter('edge-tts', 'edge', synth);
}

export function kokoroAdapter(synth: SpeechSynth): ProviderAdapter {
  return injectedAdapter('kokoro-local', 'kokoro', synth);
}

/** OpenAI /v1/audio/speech. */
export const openAiTtsAdapter: ProviderAdapter = {
  api: 'openai-tts',
  kind: 'tts',
  async run(request, ctx) {
    if (request.kind !== 'tts')
      throw new ProviderError({ code: 'unsupported', provider: 'openai', message: 'TTS only' });
    const voice = requireVoice(request);
    const res = await ctx.fetch(`${ctx.provider.baseUrl}/audio/speech`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.apiKey}` },
      body: JSON.stringify({
        model: ctx.offering.model,
        input: request.text,
        voice,
        response_format: 'wav',
        speed: clampSpeed(request.speed),
      }),
      signal: ctx.signal,
    });
    const audio = await readAudio(res, 'openai', 'audio/wav');
    return { audio, usage: { units: request.text.length, unit: 'chars' } };
  },
};

/** ElevenLabs text-to-speech/{voice_id}. */
export const elevenLabsTtsAdapter: ProviderAdapter = {
  api: 'elevenlabs-tts',
  kind: 'tts',
  async run(request, ctx) {
    if (request.kind !== 'tts')
      throw new ProviderError({ code: 'unsupported', provider: 'elevenlabs', message: 'TTS only' });
    const voice = requireVoice(request);
    const url = `${ctx.provider.baseUrl}/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`;
    const speed = clampSpeed(request.speed);
    const res = await ctx.fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'xi-api-key': ctx.apiKey },
      body: JSON.stringify({
        text: request.text,
        model_id: ctx.offering.model,
        voice_settings: speed === 1 ? undefined : { speed: Math.min(1.2, Math.max(0.7, speed)) },
      }),
      signal: ctx.signal,
    });
    const audio = await readAudio(res, 'elevenlabs', 'audio/mpeg');
    return { audio, usage: { units: request.text.length, unit: 'chars' } };
  },
};

/** Gemini generateContent with an AUDIO response modality (PCM in base64). */
export const geminiTtsAdapter: ProviderAdapter = {
  api: 'gemini-tts',
  kind: 'tts',
  async run(request, ctx) {
    if (request.kind !== 'tts')
      throw new ProviderError({ code: 'unsupported', provider: 'gemini', message: 'TTS only' });
    const voice = requireVoice(request);

    const res = await ctx.fetch(
      `${ctx.provider.baseUrl}/models/${encodeURIComponent(ctx.offering.model)}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': ctx.apiKey },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: request.text }] }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
          },
        }),
        signal: ctx.signal,
      },
    );

    const body = await res.text();
    if (!res.ok) throw httpError('gemini', res.status, body);

    let json: {
      candidates?: { content?: { parts?: { inlineData?: { data?: string; mimeType?: string } }[] } }[];
      promptFeedback?: { blockReason?: string };
    };
    try {
      json = JSON.parse(body);
    } catch {
      throw new ProviderError({ code: 'server', provider: 'gemini', message: 'Gemini returned a non-JSON body' });
    }
    if (json.promptFeedback?.blockReason) {
      throw new ProviderError({
        code: 'content_policy',
        provider: 'gemini',
        message: `Gemini blocked the prompt (${json.promptFeedback.blockReason})`,
        retryable: false,
      });
    }
    const inline = json.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
    if (!inline?.data) {
      throw new ProviderError({
        code: 'bad_request',
        provider: 'gemini',
        message: 'Gemini returned no audio for this request',
      });
    }
    const pcm = base64ToBytes(inline.data);
    const rateMatch = /rate=(\d+)/.exec(inline.mimeType ?? '');
    const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
    return {
      audio: { bytes: pcmToWav(pcm, sampleRate, 1, 16), mime: 'audio/wav' },
      usage: { units: request.text.length, unit: 'chars' },
    };
  },
};

export const geminiInteractionsTtsAdapter: ProviderAdapter = {
  api: 'gemini-interactions-tts',
  kind: 'tts',
  async run(request, ctx) {
    if (request.kind !== 'tts') {
      throw new ProviderError({ code: 'unsupported', provider: 'gemini', message: 'TTS only' });
    }
    const response = await ctx.fetch(`${ctx.provider.baseUrl}/interactions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Api-Revision': '2026-05-20',
        'x-goog-api-key': ctx.apiKey,
      },
      body: JSON.stringify({
        model: ctx.offering.model,
        input: [{ type: 'user_input', content: [{ type: 'text', text: request.text }] }],
        response_format: { type: 'audio' },
        generation_config: { speech_config: [{ voice: requireVoice(request) }] },
      }),
      signal: ctx.signal,
    });
    const body = await response.text();
    if (!response.ok) throw httpError('gemini', response.status, body);
    const interaction = JSON.parse(body) as {
      steps?: { type: string; content?: { type: string; data?: string }[] }[];
    };
    const audio = interaction.steps?.filter((step) => step.type === 'model_output')
      .flatMap((step) => step.content ?? [])
      .filter((part) => part.type === 'audio' && part.data).at(-1);
    if (!audio?.data) {
      throw new ProviderError({ code: 'server', provider: 'gemini', message: 'Gemini returned no speech audio.', retryable: false });
    }
    return {
      audio: { bytes: base64ToBytes(audio.data), mime: 'audio/wav' },
      usage: { units: request.text.length, unit: 'chars' },
    };
  },
};

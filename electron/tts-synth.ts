// Real synthesizers for the two free engines. Both are injected into the TTS
// adapters, so the worker never imports Electron and tests never touch a socket.
import type { SpeechSynth } from '../src/core/providers/tts/adapters';

export interface LogFn {
  (message: string): void;
}

/**
 * Edge Read Aloud ("free online") through msedge-tts (MIT, actively maintained).
 * The library talks to Microsoft's Read Aloud websocket; it is an unofficial use
 * of a Microsoft service, so Terms of Service compliance is the user's call.
 */
export function createEdgeSynth(log: LogFn): SpeechSynth {
  return {
    async synthesize({ text, voice, speed }) {
      const { MsEdgeTTS, OUTPUT_FORMAT } = await import('msedge-tts');
      const tts = new MsEdgeTTS({ connectionTimeoutMs: 15000, synthesisTimeoutMs: 120000 });
      // escape so user text can never inject SSML.
      const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
      const { audioStream } = tts.toStream(escaped, { rate: speed });

      const chunks: Uint8Array[] = [];
      await new Promise<void>((resolve, reject) => {
        audioStream.on('data', (chunk: Buffer) => chunks.push(new Uint8Array(chunk)));
        audioStream.on('end', () => resolve());
        audioStream.on('close', () => resolve());
        audioStream.on('error', (err: Error) => reject(err));
      });
      try {
        tts.close();
      } catch {
        /* socket already gone */
      }
      if (chunks.length === 0) throw new Error('Edge TTS returned no audio');
      const total = chunks.reduce((n, c) => n + c.length, 0);
      const bytes = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
      }
      log('edge tts: ' + voice + ' ' + bytes.length + ' bytes');
      return { bytes, mime: 'audio/mpeg' };
    },
  };
}

/**
 * Kokoro via onnxruntime, loaded lazily from the optional "kokoro-js" package.
 * The model is downloaded on first use and cached by that package. CPU-only.
 */
export function createKokoroSynth(log: LogFn): SpeechSynth {
  let pipelinePromise: Promise<unknown> | null = null;

  const loadPipeline = async (): Promise<{ generate: (text: string, opts: unknown) => Promise<unknown> }> => {
    try {
      // Optional dependency: resolved at runtime so the app builds without it.
      const moduleName = 'kokoro-js';
      const mod = (await import(moduleName)) as {
        KokoroTTS?: { from_pretrained: (id: string) => Promise<unknown> };
      };
      if (!mod.KokoroTTS) throw new Error('kokoro-js has no KokoroTTS export');
      return (await mod.KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX')) as {
        generate: (text: string, opts: unknown) => Promise<unknown>;
      };
    } catch (err) {
      throw new Error(
        'Local Kokoro engine is not installed. Run "npm install kokoro-js" (Apache-2.0) to enable it. ' +
          (err instanceof Error ? err.message : String(err)),
      );
    }
  };

  return {
    async synthesize({ text, voice, speed }) {
      pipelinePromise ??= loadPipeline();
      const tts = (await pipelinePromise) as {
        generate: (text: string, opts: unknown) => Promise<{ toWav: () => ArrayBuffer } | { data: Float32Array }>;
      };
      const result = await tts.generate(text, { voice, speed });
      if (result && typeof (result as { toWav?: unknown }).toWav === 'function') {
        const wav = (result as { toWav: () => ArrayBuffer }).toWav();
        log('kokoro wav: ' + voice);
        return { bytes: new Uint8Array(wav), mime: 'audio/wav' };
      }
      throw new Error('kokoro-js did not return WAV audio');
    },
  };
}

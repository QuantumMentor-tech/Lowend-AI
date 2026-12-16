// Renders one scene's audio: one segment per narration/dialogue line, each with
// its own voice, then a concatenated scene file when the formats allow it.
import path from 'node:path';
import type {
  NarrationSceneInput,
  NarrationSegment,
  NarrationSettings,
  SceneAudioInfo,
  VoiceRef,
} from '../../shared/providers';
import type { ProviderRouter } from '../providers/router';
import { ProviderError } from '../providers/errors';
import { audioDurationSec, concatWav, extensionForMime } from '../audio';
import { planScene } from './plan';
import type { SceneAudioStore } from './store';

export interface NarrationDeps {
  router: ProviderRouter;
  store: SceneAudioStore;
  /** Folder for one project's audio files. */
  outDir(projectId: string): string;
  writeFile(file: string, data: Uint8Array): Promise<void>;
  mkdirp(dir: string): Promise<void>;
  joinSegments?(files: string[], outputFile: string, signal?: AbortSignal): Promise<void>;
  now?: () => number;
  log?(message: string): void;
}

export interface RenderSceneInput {
  projectId: string;
  scene: NarrationSceneInput;
  settings: NarrationSettings;
  signal?: AbortSignal;
}

interface Synthesized {
  bytes: Uint8Array;
  mime: string;
  provider: string;
  voice: string;
  fallbackUsed: boolean;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function slug(value: string): string {
  const cleaned = value
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return cleaned || 'line';
}

/** Words per second fallback when a container cannot be parsed. */
function estimateDurationSec(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(0.4, words / 2.5);
}

export function sceneAudioFileName(sceneIdx: number): string {
  return 'scene-' + pad2(sceneIdx + 1) + '.wav';
}

export class NarrationService {
  private readonly deps: NarrationDeps;
  private readonly now: () => number;

  constructor(deps: NarrationDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
  }

  private async synthesize(
    projectId: string,
    text: string,
    voice: VoiceRef,
    signal?: AbortSignal,
  ): Promise<Omit<Synthesized, 'fallbackUsed'>> {
    const result = await this.deps.router.run(
      { kind: 'tts', text, voice: voice.voice, speed: voice.speed },
      { projectId, action: 'narration', signal, preferProvider: voice.provider === 'edge' && voice.voice === 'en-US-AriaNeural' ? undefined : voice.provider },
    );
    if (!result.audio) {
      throw new ProviderError({
        code: 'unsupported',
        provider: result.provider,
        message: 'The TTS provider returned no audio',
        retryable: false,
      });
    }
    return { bytes: result.audio.bytes, mime: result.audio.mime, provider: result.provider, voice: result.voice ?? voice.voice };
  }

  /** Synthesize one segment, falling back to the configured voice once. */
  private async synthesizeWithFallback(
    projectId: string,
    text: string,
    voice: VoiceRef,
    settings: NarrationSettings,
    signal?: AbortSignal,
  ): Promise<Synthesized> {
    try {
      const out = await this.synthesize(projectId, text, voice, signal);
      return { ...out, fallbackUsed: false };
    } catch (err) {
      const fallback = settings.fallback;
      const canFallback =
        fallback && Boolean(fallback.voice) && (fallback.voice !== voice.voice || fallback.provider !== voice.provider);
      if (!canFallback) throw err;
      this.deps.log?.('voice ' + voice.voice + ' failed, using fallback ' + fallback.voice);
      const out = await this.synthesize(projectId, text, fallback, signal);
      return { ...out, fallbackUsed: true };
    }
  }

  async renderScene(input: RenderSceneInput): Promise<SceneAudioInfo> {
    const { projectId, scene, settings } = input;
    const dir = this.deps.outDir(projectId);
    await this.deps.mkdirp(dir);

    const planned = planScene(scene, settings);
    const segments: NarrationSegment[] = [];
    const wavParts: Uint8Array[] = [];
    let total = 0;
    let allWav = true;

    for (let i = 0; i < planned.length; i++) {
      const segment = planned[i];
      const out = await this.synthesizeWithFallback(projectId, segment.text, segment.voice, settings, input.signal);
      const extension = extensionForMime(out.mime);
      const file = path.join(
        dir,
        'scene-' + pad2(scene.idx + 1) + '-' + slug(segment.role) + '-' + (i + 1) + '.' + extension,
      );
      await this.deps.writeFile(file, out.bytes);

      const measured = audioDurationSec(out.bytes);
      const durationSec = measured ?? estimateDurationSec(segment.text);
      if (measured === null) {
        this.deps.log?.('could not read duration of ' + file + '; estimated ' + durationSec.toFixed(2) + 's');
      }
      total += durationSec;
      segments.push({
        role: segment.role,
        text: segment.text,
        provider: out.provider,
        voice: out.voice,
        path: file,
        durationSec,
        fallbackUsed: out.fallbackUsed,
      });
      if (out.mime.includes('wav')) wavParts.push(out.bytes);
      else allWav = false;
    }

    let scenePath: string | null = segments.length === 1 ? segments[0].path : null;
    if (allWav && wavParts.length > 1) {
      const joined = concatWav(wavParts);
      if (joined) {
        const file = path.join(dir, sceneAudioFileName(scene.idx));
        await this.deps.writeFile(file, joined);
        scenePath = file;
      }
    }
    if (!scenePath && segments.length > 1 && this.deps.joinSegments) {
      const file = path.join(dir, sceneAudioFileName(scene.idx));
      await this.deps.joinSegments(segments.map((segment) => segment.path), file, input.signal);
      scenePath = file;
    }

    const info: SceneAudioInfo = {
      projectId,
      sceneIdx: scene.idx,
      scenePath,
      durationSec: Math.round(total * 1000) / 1000,
      segments,
      voiceMode: settings.mode,
      updatedAt: this.now(),
    };
    this.deps.store.upsert(info);
    return info;
  }
}

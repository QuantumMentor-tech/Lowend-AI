// Job definitions: one step per scene so a render is resumable scene by scene.
import path from 'node:path';
import type { CaptionInfo, NarrationRenderInput, NarrationSceneInput, SceneAudioInfo } from '../../shared/providers';
import type { JobDefinition, StepRunContext } from '../jobs/types';
import { buildSrt, groupWordsIntoCues, parseWhisperJson, transcribeAudio, type TimedWord } from '../audio';
import type { SceneAudioStore } from './store';
import type { NarrationService } from './service';
import { sceneAudioFileName } from './service';

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function safeId(projectId: string): string {
  return projectId.replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 80) || 'project';
}

export function createNarrationJob(deps: { service: NarrationService }): JobDefinition {
  return {
    id: 'narration.render',
    title: 'Render narration',
    build(params) {
      const input = params as unknown as NarrationRenderInput;
      const scenes: NarrationSceneInput[] = Array.isArray(input.scenes) ? input.scenes : [];
      const settings = input.settings;
      if (!settings || !input.projectId) throw new Error('narration job needs a projectId and settings');

      return scenes.map((scene) => ({
        key: 'scene-' + scene.idx,
        title: 'Scene ' + (scene.idx + 1) + ' narration',
        // Same scene + same voices + same text = same audio, so a restart or a
        // re-run never pays for it twice.
        cacheKey: JSON.stringify({
          projectId: input.projectId,
          idx: scene.idx,
          narration: scene.narration,
          dialogue: scene.dialogue,
          settings,
        }),
        async run(ctx: StepRunContext) {
          const info = await deps.service.renderScene({
            projectId: input.projectId,
            scene,
            settings,
            signal: ctx.signal,
          });
          ctx.log('scene ' + (scene.idx + 1) + ' rendered in ' + info.durationSec.toFixed(2) + 's');
          return { durationSec: info.durationSec, scenePath: info.scenePath, segments: info.segments.length };
        },
      }));
    },
  };
}

export interface CaptionsJobParams {
  projectId: string;
  scenes: SceneAudioInfo[];
  whisper: { binPath: string; modelPath: string; language?: string };
  outDir: string;
}

export interface CaptionsJobDeps {
  store: SceneAudioStore;
  writeFile(file: string, data: string | Uint8Array): Promise<void>;
  readFile(file: string): Promise<string>;
  exists(file: string): Promise<boolean>;
  exec(file: string, args: string[]): Promise<{ code: number; stdout: string; stderr: string }>;
  now?: () => number;
}

/** Per-scene word timestamps, then one merged .srt for the whole project. */
export function createCaptionsJob(deps: CaptionsJobDeps): JobDefinition {
  return {
    id: 'captions.export',
    title: 'Export captions',
    build(params) {
      const input = params as unknown as CaptionsJobParams;
      const scenes = (Array.isArray(input.scenes) ? input.scenes : []).filter((scene) => Boolean(scene.scenePath));
      if (!input.projectId || scenes.length === 0) throw new Error('captions job needs rendered scenes');
      const captionsDir = path.join(input.outDir, safeId(input.projectId));

      const wordsFile = (idx: number) => path.join(captionsDir, 'scene-' + pad2(idx + 1) + '.words.json');
      const srtFile = path.join(captionsDir, 'captions.srt');

      const steps = scenes.map((scene) => ({
        key: 'transcribe-' + scene.sceneIdx,
        title: 'Transcribe scene ' + (scene.sceneIdx + 1),
        cacheKey: JSON.stringify({
          audio: scene.scenePath,
          duration: scene.durationSec,
          whisper: input.whisper,
        }),
        async run(ctx: StepRunContext) {
          const result = await transcribeAudio(scene.scenePath as string, {
            binPath: input.whisper.binPath,
            modelPath: input.whisper.modelPath,
            language: input.whisper.language,
            outputBase: path.join(captionsDir, 'whisper-' + pad2(scene.sceneIdx + 1)),
            exec: deps.exec,
            readFile: deps.readFile,
            exists: deps.exists,
          });
          await deps.writeFile(wordsFile(scene.sceneIdx), JSON.stringify({ words: result.words }));
          ctx.log(result.words.length + ' words in scene ' + (scene.sceneIdx + 1));
          return { words: result.words.length };
        },
      }));

      steps.push({
        key: 'srt',
        title: 'Write captions.srt',
        cacheKey: JSON.stringify({
          projectId: input.projectId,
          scenes: scenes.map((s) => [s.sceneIdx, s.durationSec, s.scenePath]),
          whisper: input.whisper,
        }),
        async run(ctx: StepRunContext) {
          const words: TimedWord[] = [];
          let offset = 0;
          const ordered = [...scenes].sort((a, b) => a.sceneIdx - b.sceneIdx);
          for (const scene of ordered) {
            const file = wordsFile(scene.sceneIdx);
            if (await deps.exists(file)) {
              const parsed = parseWhisperJson(JSON.parse(await deps.readFile(file)));
              for (const word of parsed.words) {
                words.push({ text: word.text, start: word.start + offset, end: word.end + offset });
              }
            }
            offset += scene.durationSec;
          }
          if (words.length === 0) throw new Error('no transcriptions were produced');
          const cues = groupWordsIntoCues(words);
          await deps.writeFile(srtFile, buildSrt(cues));
          const info: CaptionInfo & { words: TimedWord[] } = {
            projectId: input.projectId,
            srtPath: srtFile,
            cueCount: cues.length,
            wordCount: words.length,
            updatedAt: (deps.now ?? Date.now)(),
            words,
          };
          deps.store.saveCaptions(info);
          ctx.log('captions: ' + cues.length + ' cues, ' + words.length + ' words');
          return { cues: cues.length, words: words.length, srtPath: srtFile };
        },
      });

      return steps;
    },
  };
}

export { sceneAudioFileName };

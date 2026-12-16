// "Build everything": voice per scene, pictures per group, timeline, render.
// One job, one step per unit of work, so Stop/Resume and caching come for free.
import path from 'node:path';
import type { BuildMode } from '../../shared/build';
import type { SceneReference } from '../../shared/characters';
import type { NarrationSceneInput, NarrationSettings } from '../../shared/providers';
import type { PictureGroup, VisualSettings } from '../../shared/visuals';
import type { RenderProgress, RenderResult, Timeline, TimelineLook } from '../../shared/timeline';
import type { JobDefinition, JobStepDef } from '../jobs/types';
import { planVisuals } from '../visuals/pacing';
import { PREVIEW_SCENES } from './timeline';

export interface PipelineScene extends NarrationSceneInput {
  imgPrompt: string;
  characterNames?: string[];
  placeName?: string | null;
}

export interface BuildJobParams {
  encoderPreference?: 'auto' | 'gpu' | 'cpu';
  projectId: string;
  /** preview | full | changed. `preview` is also honoured from the old flag. */
  mode?: BuildMode;
  preview: boolean;
  scenes: PipelineScene[];
  narration: NarrationSettings;
  visual: VisualSettings;
  width: number;
  height: number;
  fps: number;
  crossfadeSec: number;
  burnCaptions: boolean;
  /** Resolved look (grade, effects, captions, watermark). */
  look?: TimelineLook | null;
  /** Folder that receives video.mp4 + captions.srt (absolute). */
  outputDir: string;
  /**
   * Per-enqueue value (the job id). It keeps "Build everything" from returning a
   * stale cached MP4 when the user presses it again, while a resume of the same
   * job still hits the cache. A "changed" build intentionally omits it, so an
   * unchanged storyboard returns the previous MP4 instead of re-encoding.
   */
  nonce?: string;
  visualRevision?: readonly (readonly [number, string, string])[];
  /**
   * Scenes to re-record. Their voice and picture steps skip the cache, so a
   * "re-record this scene" never returns the take the user asked to replace.
   */
  forceScenes?: number[];
  /** Scenes the user accepted as placeholders (no provider call). */
  placeholders?: number[];
  /** Optional cap; the build stops once actual spend crosses it. */
  spendingCapUsd?: number | null;
  /** Epoch ms the job was enqueued; used to sum the cost ledger. */
  startedAt?: number;
  /** Planning estimate, carried through to the export record. */
  estimate?: { lowUsd: number; highUsd: number };
}

/** Everything the timeline builder needs; also the render step's cache key. */
export interface TimelineOptions {
  projectId: string;
  preview: boolean;
  scenes: PipelineScene[];
  visual: VisualSettings;
  width: number;
  height: number;
  fps: number;
  crossfadeSec: number;
  burnCaptions: boolean;
  /** Resolved look; `undefined` means "ask the dependency", `null` means none. */
  look?: TimelineLook | null;
  /** Folder that receives video.mp4 + captions.srt. */
  outputDir: string;
  /** Keep only the first N scenes (preview builds). */
  limit: number | null;
  /** Picture used when every planned group failed (a build never hard-stops). */
  placeholderPath?: string | null;
  /** Scenes the user accepted as placeholders: neutral picture, no narration. */
  placeholderScenes?: number[];
}

export interface PipelineDeps {
  clipForScene?(projectId: string, sceneIdx: number): string | null;
  voiceScene(
    projectId: string,
    scene: PipelineScene,
    settings: NarrationSettings,
    signal: AbortSignal,
  ): Promise<{ durationSec: number }>;
  picture(
    projectId: string,
    group: PictureGroup,
    settings: VisualSettings,
    references: SceneReference[],
    signal: AbortSignal,
  ): Promise<{ path: string }>;
  references(projectId: string, scene: PipelineScene): SceneReference[];
  buildTimeline(options: TimelineOptions): Promise<Timeline>;
  render(
    timeline: Timeline,
    signal: AbortSignal,
    onProgress: (p: RenderProgress) => void,
    meta?: BuildRenderMeta,
  ): Promise<RenderResult>;
  /** Folder for video.mp4 + captions.srt when the caller did not pass one. */
  outputDir?(projectId: string, preview: boolean): string;
  /** Size of the finished MP4, for the result and the history list. */
  fileSize?(file: string): Promise<number>;
  /** Actual provider spend for a project since a timestamp. */
  spentUsd?(projectId: string, since: number): number;
  /** Absolute path of the placeholder picture written for this output folder. */
  placeholder?(outputDir: string): Promise<string>;
}

export interface BuildRenderMeta {
  encoderPreference?: 'auto' | 'gpu' | 'cpu';
  failedScenes: number[];
  lowUsd: number;
  highUsd: number;
  /** When the job was enqueued; the ledger is summed from here. */
  startedAt: number;
  mode: BuildMode;
}

/** Scenes a job actually covers: the first few for a preview build. */
export function pipelineScenes(params: BuildJobParams): PipelineScene[] {
  const ordered = [...(params.scenes ?? [])].sort((a, b) => a.idx - b.idx);
  const preview = params.preview || params.mode === 'preview';
  return preview ? ordered.slice(0, PREVIEW_SCENES) : ordered;
}

function sceneCacheKey(scene: PipelineScene): string {
  return JSON.stringify([scene.idx, scene.narration, scene.dialogue.map((line) => [line.speaker, line.text])]);
}

export function createBuildEverythingJob(deps: PipelineDeps): JobDefinition {
  return {
    id: 'render.build',
    title: 'Build everything',
    build(params) {
      const input = params as unknown as BuildJobParams;
      if (!input?.projectId) throw new Error('build job needs a projectId');
      input.preview = input.preview || input.mode === 'preview';
      const scenes = pipelineScenes(input);
      if (scenes.length === 0) throw new Error('nothing to build');
      if (!input.outputDir && deps.outputDir) input.outputDir = deps.outputDir(input.projectId, Boolean(input.preview));
      if (!input.outputDir) throw new Error('build job needs an output folder');

      const steps: JobStepDef[] = [];
      const forced = new Set((input.forceScenes ?? []).map(Number));
      const placeholders = new Set((input.placeholders ?? []).map(Number));
      const failed = new Set<number>();
      const cap = input.spendingCapUsd && input.spendingCapUsd > 0 ? input.spendingCapUsd : null;
      const since = input.startedAt ?? Date.now();

      /** Stops the job (not just a scene) once the optional cap is crossed. */
      const enforceCap = (): void => {
        if (!cap || !deps.spentUsd) return;
        const spent = deps.spentUsd(input.projectId, since);
        if (spent > cap) {
          throw new Error(
            'Spending cap reached: $' + spent.toFixed(2) + ' of $' + cap.toFixed(2) + '. Raise the cap and resume.',
          );
        }
      };

      const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

      for (const scene of scenes) {
        steps.push({
          key: 'voice-' + scene.idx,
          title: 'Voice · scene ' + (scene.idx + 1),
          // A re-record must produce a new take, so its cache entry is bypassed.
          cacheKey: forced.has(scene.idx)
            ? null
            : JSON.stringify({
                projectId: input.projectId,
                scene: sceneCacheKey(scene),
                settings: input.narration,
              }),
          async run(ctx) {
            if (placeholders.has(scene.idx)) {
              ctx.log('voice placeholder for scene ' + (scene.idx + 1));
              return { placeholder: true, durationSec: 2.5 };
            }
            let result: { durationSec: number };
            try {
              result = await deps.voiceScene(input.projectId, scene, input.narration, ctx.signal);
            } catch (err) {
              failed.add(scene.idx);
              const text = message(err);
              ctx.log('voice failed: ' + text);
              // Failed attempts can still cost money, so the cap is checked on
              // both paths; a cap error is a deliberate job stop, not a scene error.
              enforceCap();
              // Per-scene errors do not stop the build by default.
              return { failed: true, error: text };
            }
            ctx.log('voice ' + result.durationSec.toFixed(1) + 's');
            enforceCap();
            return { durationSec: result.durationSec };
          },
        });
      }

      const plan = planVisuals(
        scenes.map((scene) => ({
          idx: scene.idx,
          chapter: scene.chapter,
          narration: scene.narration,
          imgPrompt: scene.imgPrompt,
          characterNames: scene.characterNames,
          placeName: scene.placeName,
        })),
        input.visual,
      );

      for (const group of plan.groups) {
        const anchorIdx = group.scenes[0]?.idx ?? 0;
        const groupScenes = group.scenes.map((scene) => scene.idx);
        steps.push({
          key: 'picture-' + group.index,
          title: 'Picture · ' + (group.index + 1) + '/' + plan.pictureCount,
          // A group covering a re-recorded scene is refilled too: its anchor
          // picture is what the new take is cut against.
          cacheKey: forced.has(anchorIdx)
            ? null
            : JSON.stringify({
                projectId: input.projectId,
                group: group.index,
                prompt: group.prompt,
                variant: group.scenes.map((scene) => scene.variant),
                visual: input.visual,
              }),
          async run(ctx) {
            // Every scene in this group was accepted as a placeholder: skip the
            // provider and reuse the neutral placeholder picture.
            if (groupScenes.length > 0 && groupScenes.every((idx) => placeholders.has(idx))) {
              const placeholder = deps.placeholder ? await deps.placeholder(input.outputDir!) : null;
              ctx.log('picture placeholder for group ' + (group.index + 1));
              return placeholder ? { path: placeholder, placeholder: true } : { placeholder: true };
            }
            const anchor = scenes.find((scene) => scene.idx === group.scenes[0]?.idx);
            const references = anchor ? deps.references(input.projectId, anchor) : [];
            let result: { path: string };
            try {
              result = await deps.picture(input.projectId, group, input.visual, references, ctx.signal);
            } catch (err) {
              const text = message(err);
              for (const idx of groupScenes) {
                if (!deps.clipForScene?.(input.projectId, idx)) failed.add(idx);
              }
              ctx.log('picture failed: ' + text);
              enforceCap();
              return { failed: true, error: text };
            }
            ctx.log('picture ' + (group.index + 1) + ' ready');
            enforceCap();
            return { path: result.path };
          },
        });
      }

      const timelineOptions: TimelineOptions = {
        projectId: input.projectId,
        preview: input.preview,
        scenes,
        visual: input.visual,
        width: input.width,
        height: input.height,
        fps: input.fps,
        crossfadeSec: input.crossfadeSec,
        burnCaptions: input.burnCaptions,
        look: input.look ?? null,
        outputDir: input.outputDir,
        limit: input.preview ? PREVIEW_SCENES : null,
        placeholderPath: null,
        placeholderScenes: [...placeholders],
      };

      steps.push({
        key: 'timeline',
        title: 'Timeline · captions & music',
        // A re-recorded take has a new length, so its timeline cannot be reused.
        cacheKey: forced.size ? null : JSON.stringify({ projectId: input.projectId, timelineOptions }),
        async run(ctx) {
          if (deps.placeholder) timelineOptions.placeholderPath = await deps.placeholder(input.outputDir!);
          const timeline = await deps.buildTimeline(timelineOptions);
          ctx.log(
            'timeline: ' +
              timeline.tracks.pictures.length +
              ' pictures · ' +
              timeline.tracks.voice.length +
              ' voice · ' +
              timeline.durationSec.toFixed(1) +
              's',
          );
          return { durationSec: timeline.durationSec, pictures: timeline.tracks.pictures.length };
        },
      });

      steps.push({
        key: 'render',
        title: 'Render MP4',
        // A fresh full/preview enqueue renders again (a picture may have changed
        // on disk with the same prompt). A "changed" build keeps the cache, so an
        // untouched storyboard returns the previous MP4; resuming keeps it too.
        cacheKey: JSON.stringify({
          projectId: input.projectId,
          timelineOptions,
          cameraTimingVersion: 2,
          visualRevision: input.visualRevision ?? null,
          encoderPreference: input.encoderPreference ?? 'auto',
          nonce: input.mode === 'changed' && !forced.size ? null : (input.nonce ?? null),
        }),
        async run(ctx) {
          if (deps.placeholder) timelineOptions.placeholderPath = await deps.placeholder(input.outputDir!);
          const timeline = await deps.buildTimeline(timelineOptions);
          const result = await deps.render(
            timeline,
            ctx.signal,
            (progress) => {
              ctx.progress(
                progress.fraction,
                progress.message + (progress.etaSec ? ' · ETA ' + progress.etaSec + 's' : ''),
              );
            },
            {
              failedScenes: [...failed].sort((a, b) => a - b),
              encoderPreference: input.encoderPreference,
              lowUsd: input.estimate?.lowUsd ?? 0,
              highUsd: input.estimate?.highUsd ?? 0,
              startedAt: since,
              mode: input.mode ?? (input.preview ? 'preview' : 'full'),
            },
          );
          ctx.log('rendered ' + result.encoder + ' in ' + result.wallSec.toFixed(1) + 's');
          return { mp4: result.mp4Path, srt: result.srtPath, encoder: result.encoder };
        },
      });

      steps.push({
        key: 'export',
        title: 'Export · size & history',
        // Cheap: just stat the finished file and record what was built.
        cacheKey: null,
        async run(ctx) {
          const mp4 = path.join(input.outputDir!, 'video.mp4');
          let fileSizeBytes = 0;
          try {
            fileSizeBytes = deps.fileSize ? await deps.fileSize(mp4) : 0;
          } catch {
            fileSizeBytes = 0;
          }
          ctx.log('export ' + (fileSizeBytes / 1024 / 1024).toFixed(1) + ' MB');
          return {
            mp4,
            fileSizeBytes,
            failedScenes: [...failed].sort((a, b) => a - b),
          };
        },
      });

      return steps;
    },
  };
}

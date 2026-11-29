// "Build everything": voice per scene, pictures per group, timeline, render.
// One job, one step per unit of work, so Stop/Resume and caching come for free.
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
  projectId: string;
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
   * job still hits the cache. Pictures can change on disk with the same path.
   */
  nonce?: string;
  /**
   * Scenes to re-record. Their voice and picture steps skip the cache, so a
   * "re-record this scene" never returns the take the user asked to replace.
   */
  forceScenes?: number[];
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
}

export interface PipelineDeps {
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
  render(timeline: Timeline, signal: AbortSignal, onProgress: (p: RenderProgress) => void): Promise<RenderResult>;
  /** Folder for video.mp4 + captions.srt when the caller did not pass one. */
  outputDir?(projectId: string, preview: boolean): string;
}

/** Scenes a job actually covers: the first few for a preview build. */
export function pipelineScenes(params: BuildJobParams): PipelineScene[] {
  const ordered = [...(params.scenes ?? [])].sort((a, b) => a.idx - b.idx);
  return params.preview ? ordered.slice(0, PREVIEW_SCENES) : ordered;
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
      const scenes = pipelineScenes(input);
      if (scenes.length === 0) throw new Error('nothing to build');
      if (!input.outputDir && deps.outputDir) input.outputDir = deps.outputDir(input.projectId, Boolean(input.preview));
      if (!input.outputDir) throw new Error('build job needs an output folder');

      const steps: JobStepDef[] = [];
      const forced = new Set((input.forceScenes ?? []).map(Number));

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
            const result = await deps.voiceScene(input.projectId, scene, input.narration, ctx.signal);
            ctx.log('voice ' + result.durationSec.toFixed(1) + 's');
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
            const anchor = scenes.find((scene) => scene.idx === group.scenes[0]?.idx);
            const references = anchor ? deps.references(input.projectId, anchor) : [];
            const result = await deps.picture(input.projectId, group, input.visual, references, ctx.signal);
            ctx.log('picture ' + (group.index + 1) + ' ready');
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
      };

      steps.push({
        key: 'timeline',
        title: 'Timeline',
        // A re-recorded take has a new length, so its timeline cannot be reused.
        cacheKey: forced.size ? null : JSON.stringify({ projectId: input.projectId, timelineOptions }),
        async run(ctx) {
          const timeline = await deps.buildTimeline(timelineOptions);
          ctx.log(
            'timeline: ' + timeline.tracks.pictures.length + ' pictures · ' + timeline.durationSec.toFixed(1) + 's',
          );
          return { durationSec: timeline.durationSec, pictures: timeline.tracks.pictures.length };
        },
      });

      steps.push({
        key: 'render',
        title: 'Render MP4',
        // A fresh enqueue renders again (a picture may have changed on disk with
        // the same prompt); resuming the same job keeps its cached result.
        cacheKey: JSON.stringify({ projectId: input.projectId, timelineOptions, nonce: input.nonce ?? null }),
        async run(ctx) {
          const timeline = await deps.buildTimeline(timelineOptions);
          const result = await deps.render(timeline, ctx.signal, (progress) => {
            ctx.progress(
              progress.fraction,
              progress.message + (progress.etaSec ? ' · ETA ' + progress.etaSec + 's' : ''),
            );
          });
          ctx.log('rendered ' + result.encoder + ' in ' + result.wallSec.toFixed(1) + 's');
          return { mp4: result.mp4Path, srt: result.srtPath, encoder: result.encoder };
        },
      });

      return steps;
    },
  };
}

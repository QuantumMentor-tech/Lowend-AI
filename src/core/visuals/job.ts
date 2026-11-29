// One job step per picture group. A group covers one to three scenes, so a
// kill/restart re-renders only the pictures that were not finished.
import type { JobDefinition } from '../jobs/types';
import type { SceneReference } from '../../shared/characters';
import type { VisualSceneInput, VisualSettings } from '../../shared/visuals';
import { planVisuals } from './pacing';
import { fillGroup, type VisualDeps } from './service';

export interface VisualsJobParams {
  projectId: string;
  scenes: VisualSceneInput[];
  settings: VisualSettings;
}

/** Per-picture extras the pipeline can supply without new params. */
export interface VisualsJobHooks {
  references?: (projectId: string, scene: VisualSceneInput) => SceneReference[];
  /** Shot language appended to the picture prompt (Auto Director). */
  shotLanguage?: (projectId: string, sceneIdx: number) => string | null;
  /** Per-scene image provider/model override. */
  prefer?: (projectId: string, sceneIdx: number) => { provider?: string; model?: string } | null;
}

export function createVisualsJob(deps: VisualDeps, hooks: VisualsJobHooks = {}): JobDefinition {
  return {
    id: 'visuals.fill',
    title: 'Fill scenes with pictures',
    build(params) {
      const input = params as unknown as VisualsJobParams;
      if (!input.projectId || !Array.isArray(input.scenes)) throw new Error('visuals job needs scenes');
      const plan = planVisuals(input.scenes, input.settings);

      return plan.groups.map((group) => {
        const anchor = input.scenes.find((scene) => scene.idx === group.scenes[0]?.idx);
        const anchorIdx = anchor?.idx ?? 0;
        return {
          key: 'picture-' + group.index,
          title:
            'Picture ' +
            (group.index + 1) +
            ' · ' +
            group.scenes.length +
            ' scene' +
            (group.scenes.length === 1 ? '' : 's'),
          cacheKey: JSON.stringify({
            projectId: input.projectId,
            prompt: group.prompt,
            settings: input.settings,
            // Tag changes alter the reference sheets, so they must not hit a stale cache entry.
            characterNames: anchor?.characterNames ?? [],
            placeName: anchor?.placeName ?? null,
            // A shot or an override changes the picture, so it must miss the cache.
            shot: hooks.shotLanguage?.(input.projectId, anchorIdx) ?? null,
            prefer: hooks.prefer?.(input.projectId, anchorIdx) ?? null,
          }),
          async run(ctx) {
            const references = anchor && hooks.references ? hooks.references(input.projectId, anchor) : [];
            const asset = await fillGroup(deps, {
              projectId: input.projectId,
              group,
              settings: input.settings,
              references,
              shotLanguage: hooks.shotLanguage?.(input.projectId, anchorIdx) ?? null,
              prefer: hooks.prefer?.(input.projectId, anchorIdx) ?? null,
            });
            for (const warning of asset.warnings ?? []) ctx.log(warning);
            ctx.log('picture ' + (group.index + 1) + ' from ' + asset.provider);
            return { path: asset.path, source: asset.source, license: asset.license };
          },
        };
      });
    },
  };
}

export interface VisualsBatchJobParams {
  projectId: string;
  scenes: VisualSceneInput[];
  settings: VisualSettings;
  /** Group indexes to redo; empty means every group. */
  groupIndexes?: number[];
}

export const VISUALS_BATCH_JOB_ID = 'visuals.batch';

/**
 * Re-fill a chosen set of pictures (the "regenerate these" control) as one job,
 * one step per picture. Each step forces a fresh call, so the prompt cache never
 * returns the picture the user asked to replace.
 */
export function createVisualsBatchJob(deps: VisualDeps, hooks: VisualsJobHooks = {}): JobDefinition {
  return {
    id: VISUALS_BATCH_JOB_ID,
    title: 'Regenerate pictures',
    build(params) {
      const input = params as unknown as VisualsBatchJobParams;
      if (!input.projectId || !Array.isArray(input.scenes) || input.scenes.length === 0) {
        throw new Error('regenerate job needs scenes');
      }
      const plan = planVisuals(input.scenes, input.settings);
      const wanted =
        Array.isArray(input.groupIndexes) && input.groupIndexes.length ? new Set(input.groupIndexes.map(Number)) : null;
      const groups = plan.groups.filter((group) => !wanted || wanted.has(group.index));
      if (groups.length === 0) throw new Error('no picture was selected');

      return groups.map((group) => {
        const anchor = input.scenes.find((scene) => scene.idx === group.scenes[0]?.idx);
        const anchorIdx = anchor?.idx ?? 0;
        return {
          key: 'repicture-' + group.index,
          title: 'Regenerate picture ' + (group.index + 1),
          cacheKey: null,
          async run(ctx) {
            const references = anchor && hooks.references ? hooks.references(input.projectId, anchor) : [];
            const asset = await fillGroup(deps, {
              projectId: input.projectId,
              group,
              settings: input.settings,
              references,
              force: true,
              shotLanguage: hooks.shotLanguage?.(input.projectId, anchorIdx) ?? null,
              prefer: hooks.prefer?.(input.projectId, anchorIdx) ?? null,
            });
            for (const warning of asset.warnings ?? []) ctx.log(warning);
            ctx.log('picture ' + (group.index + 1) + ' replaced by ' + asset.provider);
            return { path: asset.path, source: asset.source, license: asset.license };
          },
        };
      });
    },
  };
}

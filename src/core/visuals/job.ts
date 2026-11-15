// One job step per picture group. A group covers one to three scenes, so a
// kill/restart re-renders only the pictures that were not finished.
import type { JobDefinition } from '../jobs/types';
import type { VisualSceneInput, VisualSettings } from '../../shared/visuals';
import { planVisuals } from './pacing';
import { fillGroup, type VisualDeps } from './service';

export interface VisualsJobParams {
  projectId: string;
  scenes: VisualSceneInput[];
  settings: VisualSettings;
}

export function createVisualsJob(deps: VisualDeps): JobDefinition {
  return {
    id: 'visuals.fill',
    title: 'Fill scenes with pictures',
    build(params) {
      const input = params as unknown as VisualsJobParams;
      if (!input.projectId || !Array.isArray(input.scenes)) throw new Error('visuals job needs scenes');
      const plan = planVisuals(input.scenes, input.settings);

      return plan.groups.map((group) => ({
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
        }),
        async run(ctx) {
          const asset = await fillGroup(deps, {
            projectId: input.projectId,
            group,
            settings: input.settings,
          });
          ctx.log('picture ' + (group.index + 1) + ' from ' + asset.provider);
          return { path: asset.path, source: asset.source, license: asset.license };
        },
      }));
    },
  };
}

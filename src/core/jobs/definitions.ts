// Job definitions registered with the engine. A definition builds an ordered
// list of steps for a set of params.
import type { JobDefinition } from './types';

export const DEMO_JOB_ID = 'demo.ten-steps';
export const DEMO_STEP_COUNT = 10;

/** Ten one-second steps: the acceptance demo for progress, pause/resume, kill/recover and caching. */
export const demoJob: JobDefinition = {
  id: DEMO_JOB_ID,
  title: 'Demo job (10 steps)',
  build(params) {
    const salt = typeof params.salt === 'string' && params.salt ? params.salt : 'default';
    const delayMs = typeof params.stepMs === 'number' && params.stepMs > 0 ? params.stepMs : 1000;
    return Array.from({ length: DEMO_STEP_COUNT }, (_, i) => {
      const n = i + 1;
      return {
        key: `step-${n}`,
        title: `Demo step ${n} of ${DEMO_STEP_COUNT}`,
        cacheKey: JSON.stringify({ salt, n }),
        async run(ctx) {
          ctx.log(`Step ${n} started`);
          await ctx.sleep(delayMs);
          return { step: n, finishedAt: Date.now() };
        },
      };
    });
  },
};

export const DEFINITIONS: Record<string, JobDefinition> = {
  [demoJob.id]: demoJob,
};

export function getDefinition(id: string): JobDefinition | undefined {
  return DEFINITIONS[id];
}

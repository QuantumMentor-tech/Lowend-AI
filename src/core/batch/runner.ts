// The overnight runner. One job, one step per item: the job engine already gives
// resumability, pause/cancel and per-step caching, so the queue reuses it rather
// than inventing a second scheduler.
import type { JobDefinition, StepRunContext } from '../jobs/types';
import type { BatchItem, BatchRunSettings } from '../../shared/batch';
import { planBatch } from './plan';

export interface BatchRunDeps {
  /** Pre-run price of one item, from the same estimator the UI shows. */
  estimate(item: BatchItem): number;
  /**
   * Produce one item. `signal` aborts on pause/cancel. The returned cost is what
   * was actually spent, recorded against the item.
   */
  runItem(item: BatchItem, ctx: StepRunContext): Promise<{ costUsd: number; note?: string }>;
  /** Called as each item starts and finishes, so the store can follow along. */
  onItem?(item: BatchItem, phase: 'start' | 'done' | 'failed', detail?: { error?: string; costUsd?: number }): void;
  settings: BatchRunSettings;
}

export interface BatchJobParams {
  items: BatchItem[];
  settings?: BatchRunSettings;
}

export const BATCH_JOB_ID = 'batch.run';

/**
 * Build the queue as a job. Items over the cap are left out entirely (they keep
 * their `queued` status, so raising the cap and running again picks them up),
 * and already-finished items are skipped.
 */
export function createBatchJob(deps: BatchRunDeps): JobDefinition {
  return {
    id: BATCH_JOB_ID,
    title: 'Batch queue',
    build(params) {
      const input = params as unknown as BatchJobParams;
      const items = Array.isArray(input.items) ? input.items : [];
      if (items.length === 0) throw new Error('The batch queue is empty.');
      const settings = input.settings ?? deps.settings;
      const plan = planBatch(items, settings, { estimate: (item) => deps.estimate(item) });
      const runnable = new Set(plan.entries.filter((entry) => entry.action === 'run').map((entry) => entry.itemId));

      return items
        .filter((item) => runnable.has(item.id))
        .map((item) => ({
          key: 'item-' + item.id,
          title: item.title.slice(0, 60) || 'Batch item',
          // Same item text + same format = same work; a resume never pays twice.
          cacheKey: JSON.stringify({
            id: item.id,
            body: item.body,
            format: item.format,
            minutes: item.minutes,
            tone: item.tone,
            facts: item.facts,
          }),
          async run(ctx: StepRunContext) {
            deps.onItem?.(item, 'start');
            try {
              const result = await deps.runItem(item, ctx);
              deps.onItem?.(item, 'done', { costUsd: result.costUsd });
              ctx.log((item.title || 'item') + ' finished · $' + result.costUsd.toFixed(2));
              return { costUsd: result.costUsd, note: result.note ?? null };
            } catch (err) {
              const message = err instanceof Error ? err.message : String(err);
              deps.onItem?.(item, 'failed', { error: message });
              throw err;
            }
          },
        }));
    },
  };
}

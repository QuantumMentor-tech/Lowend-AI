// The overnight queue's brain: decide what runs before anything is spent. The
// cost cap is a hard stop, and the run window is a wall-clock check, so a queue
// left overnight cannot keep spending after the user is asleep.
import type { BatchItem, BatchPlan, BatchPlanEntry, BatchRunSettings } from '../../shared/batch';

export interface BatchCostInput {
  /** Estimated cost of one item, before it runs. */
  estimate(item: BatchItem): number;
}

/**
 * Walk the queue in order and mark each item run or skip. An item that would
 * push the run over the cap is skipped along with everything after it: starting
 * a cheap item after an expensive one would silently break the promise that the
 * total never exceeds the cap.
 */
export function planBatch(items: BatchItem[], settings: BatchRunSettings, cost: BatchCostInput): BatchPlan {
  const cap = Math.max(0, Number(settings.costCapUsd) || 0);
  const entries: BatchPlanEntry[] = [];
  const warnings: string[] = [];
  let cumulative = 0;
  let capReached = false;

  if (cap <= 0) {
    warnings.push('A cost cap of zero stops everything. Set a cap above zero to run the queue.');
  }

  for (const item of items) {
    if (item.status === 'done' || item.status === 'failed' || item.status === 'skipped') {
      entries.push({
        itemId: item.id,
        title: item.title,
        estimateUsd: 0,
        cumulativeUsd: Math.round(cumulative * 1e6) / 1e6,
        action: 'skip',
        reason: 'Already finished (' + item.status + ').',
      });
      continue;
    }

    const estimate = Math.max(0, Math.round(cost.estimate(item) * 1e6) / 1e6);
    const wouldBe = cumulative + estimate;
    if (capReached || wouldBe > cap) {
      capReached = true;
      entries.push({
        itemId: item.id,
        title: item.title,
        estimateUsd: estimate,
        cumulativeUsd: Math.round(wouldBe * 1e6) / 1e6,
        action: 'skip',
        reason: 'Would take the run to $' + wouldBe.toFixed(2) + ', over the $' + cap.toFixed(2) + ' cap.',
      });
      continue;
    }

    cumulative = wouldBe;
    entries.push({
      itemId: item.id,
      title: item.title,
      estimateUsd: estimate,
      cumulativeUsd: Math.round(cumulative * 1e6) / 1e6,
      action: 'run',
      reason: estimate > 0 ? 'Fits under the cap.' : 'No cost expected.',
    });
  }

  const runCount = entries.filter((entry) => entry.action === 'run').length;
  const skipCount = entries.length - runCount;
  if (runCount === 0 && items.length > 0) warnings.push('Nothing can run under the current cap.');
  if (capReached) warnings.push('The cap stops the queue partway; raise it to run the rest.');

  return {
    entries,
    runCount,
    skipCount,
    projectedUsd: Math.round(cumulative * 1e6) / 1e6,
    capUsd: cap,
    capReached,
    warnings,
  };
}

/** Minutes past midnight for "HH:MM", or null when the value is not a time. */
export function parseClock(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/**
 * Is `now` inside the run window? An empty window is always open. A window whose
 * end is before its start wraps midnight, which is the normal overnight case.
 */
export function withinWindow(settings: BatchRunSettings, now: Date): boolean {
  const start = parseClock(settings.startAt);
  const stop = parseClock(settings.stopAt);
  if (start === null && stop === null) return true;

  const minutes = now.getHours() * 60 + now.getMinutes();
  if (start !== null && stop === null) return minutes >= start;
  if (start === null && stop !== null) return minutes < stop;
  if (start !== null && stop !== null) {
    if (start === stop) return true;
    if (start < stop) return minutes >= start && minutes < stop;
    // Wraps midnight: e.g. 23:00 → 06:00.
    return minutes >= start || minutes < stop;
  }
  return true;
}

/** Milliseconds until the window next opens, or 0 when it is open now. */
export function msUntilWindow(settings: BatchRunSettings, now: Date): number {
  if (withinWindow(settings, now)) return 0;
  const start = parseClock(settings.startAt);
  if (start === null) return 0;
  const target = new Date(now);
  target.setHours(Math.floor(start / 60), start % 60, 0, 0);
  if (target.getTime() <= now.getTime()) target.setDate(target.getDate() + 1);
  return target.getTime() - now.getTime();
}

/** Next item the queue should start, honouring order and the cap plan. */
export function nextRunnable(items: BatchItem[], plan: BatchPlan): BatchItem | null {
  const allowed = new Set(plan.entries.filter((entry) => entry.action === 'run').map((entry) => entry.itemId));
  return items.find((item) => item.status === 'queued' && allowed.has(item.id)) ?? null;
}

// Pre-run price of one batch item. The same estimator feeds the plan shown to the
// user and the runner's cap check, so the cap can never be surprised by a price
// the UI did not show.
import type { BatchItem } from '../../shared/batch';
import type { ProviderRouter } from '../providers/router';
import { scriptWriterRequest } from '../ai/requests';
import { planVisuals } from '../visuals/pacing';
import type { VisualSettings } from '../../shared/visuals';

/** Rough spoken words per scene, matching the visual planner's own pacing. */
const WORDS_PER_SCENE = 30;

export interface BatchEstimateDeps {
  router: ProviderRouter;
  /** Picture settings the run will use. */
  visual: VisualSettings;
}

/** Scene count an item of this length produces, before any script exists. */
export function estimatedSceneCount(item: BatchItem): number {
  const words = Math.max(60, Math.round(item.minutes * 150));
  return Math.max(3, Math.ceil(words / WORDS_PER_SCENE));
}

/**
 * Estimated cost of one item: the script call (only for a topic), the pictures
 * and the narration. Zero for parts the catalog cannot price, so a queue of
 * local-only work reads as free rather than "unknown".
 */
export function estimateBatchItem(deps: BatchEstimateDeps, item: BatchItem): number {
  const scenes = estimatedSceneCount(item);
  let total = 0;

  if (item.kind === 'topic') {
    const script = deps.router.estimate(
      scriptWriterRequest({
        projectId: item.id,
        topic: item.body,
        minutes: item.minutes,
        tone: item.tone,
        facts: item.facts,
      }),
      { projectId: item.id, action: 'batch-script' },
    );
    if (script.available && script.estimate) total += script.estimate.amount;
  }

  const plan = planVisuals(
    Array.from({ length: scenes }, (_, idx) => ({
      idx,
      chapter: '',
      narration: 'x '.repeat(WORDS_PER_SCENE),
      imgPrompt: 'a cinematic establishing shot',
    })),
    deps.visual,
  );
  const picture = deps.router.estimate(
    { kind: 'image', prompt: 'x'.repeat(400), count: 1, aspect: deps.visual.aspect },
    { projectId: item.id, action: 'batch-picture' },
  );
  if (picture.available && picture.estimate) total += picture.estimate.amount * plan.pictureCount;

  const speech = deps.router.estimate(
    { kind: 'tts', text: 'x'.repeat(Math.max(200, Math.round(item.minutes * 150 * 6))), voice: '', speed: 1 },
    { projectId: item.id, action: 'batch-narration' },
  );
  if (speech.available && speech.estimate) total += speech.estimate.amount;

  return Math.round(total * 1e6) / 1e6;
}

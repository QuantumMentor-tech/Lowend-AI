// The Auto Director. Three rules it never breaks:
//   1. a hand-set or preset shot is a lock and is never overwritten;
//   2. every scene ends up with a shot, even when the model is unavailable;
//   3. a model answer that is unusable degrades to the deterministic shot.
import type { DirectorResult, DirectorSceneInput, SceneShot, ShotValues } from '../../shared/shots';
import type { ProviderRouter } from '../providers/router';
import { ProviderError } from '../providers/errors';
import { extractJsonObject } from '../ai/json';
import { heuristicShot, NEUTRAL_SHOT } from './heuristic';
import { coerceShotValues, describeShot } from './presets';
import { directorRequest } from './prompt';
import type { SceneShotStore } from './store';

export interface ModelShot {
  scene: number;
  values: ShotValues;
  reason: string;
}

function asNumber(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Read the model's answer into shots. An entry with a scene number and at least
 * one recognised value is kept; the rest are filled from `fallback` so a partial
 * answer still improves on nothing. Never throws.
 */
export function parseDirectorAnswer(raw: unknown, fallback: (sceneIdx: number) => ShotValues): ModelShot[] {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  const list = obj && Array.isArray(obj.shots) ? obj.shots : Array.isArray(raw) ? raw : [];
  const out: ModelShot[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const scene = asNumber(record.scene ?? record.sceneIdx ?? record.idx);
    if (scene === null || scene < 0) continue;
    const idx = Math.round(scene);
    const values = coerceShotValues(
      {
        size: record.size as ShotValues['size'],
        angle: record.angle as ShotValues['angle'],
        lens: record.lens as ShotValues['lens'],
        light: record.light as ShotValues['light'],
        motion: record.motion as ShotValues['motion'],
      },
      fallback(idx),
    );
    const reason = typeof record.reason === 'string' ? record.reason.trim().slice(0, 120) : '';
    out.push({ scene: idx, values, reason: reason || describeShot(values) });
  }
  return out;
}

export interface DirectorDeps {
  router: ProviderRouter;
  store: SceneShotStore;
  now?: () => number;
  log?(message: string): void;
}

export interface DirectorRunInput {
  projectId: string;
  scenes: DirectorSceneInput[];
  style?: string;
}

/**
 * Merge model/heuristic shots into the store without touching locked scenes.
 * Returns the shots that were written and the scenes that were skipped.
 */
export function mergeShots(
  deps: Pick<DirectorDeps, 'store' | 'now'>,
  input: {
    projectId: string;
    scenes: DirectorSceneInput[];
    fromModel: ModelShot[];
    source: 'model' | 'auto';
  },
): { shots: SceneShot[]; skipped: number[] } {
  const now = deps.now ?? Date.now;
  const existing = deps.store.map(input.projectId);
  const byScene = new Map(input.fromModel.map((shot) => [shot.scene, shot]));
  const skipped: number[] = [];
  const written: SceneShot[] = [];

  for (const scene of input.scenes) {
    const current = existing.get(scene.idx);
    if (current && (current.source === 'manual' || current.source === 'preset')) {
      skipped.push(scene.idx);
      continue;
    }
    const picked = byScene.get(scene.idx);
    const values = picked ? picked.values : heuristicShot(scene).values;
    const reason = picked ? picked.reason : heuristicShot(scene).reason;
    written.push(deps.store.put(input.projectId, scene.idx, values, input.source, reason, now()));
  }

  return { shots: written, skipped };
}

/** Deterministic pass only: works with no key, no network and no cost. */
export function directHeuristically(
  deps: Pick<DirectorDeps, 'store' | 'now'>,
  input: DirectorRunInput,
): { shots: SceneShot[]; skipped: number[] } {
  return mergeShots(deps, { projectId: input.projectId, scenes: input.scenes, fromModel: [], source: 'auto' });
}

function callInfo(result: {
  offeringId: string;
  provider: string;
  model: string;
  attempts: number;
  durationMs: number;
  cost: { estimated: number; actual: number; currency: string };
}): DirectorResult['call'] {
  return {
    offeringId: result.offeringId,
    provider: result.provider,
    model: result.model,
    attempts: result.attempts,
    durationMs: result.durationMs,
    cost: result.cost,
  };
}

/**
 * Run the Auto Director. When the LLM is unavailable the deterministic pass runs
 * instead, so the button always produces shots. A cancel is the only error that
 * propagates; everything else degrades.
 */
export async function runDirector(
  deps: DirectorDeps,
  input: DirectorRunInput,
): Promise<{ ok: true; value: DirectorResult } | { ok: false; error: { code: string; message: string } }> {
  const log = deps.log ?? (() => undefined);
  if (input.scenes.length === 0) {
    return { ok: false, error: { code: 'bad_request', message: 'Build a storyboard with at least one scene first.' } };
  }

  const fallbackFor = (idx: number): ShotValues => {
    const scene = input.scenes.find((entry) => entry.idx === idx);
    return scene ? heuristicShot(scene).values : NEUTRAL_SHOT;
  };

  let result: Awaited<ReturnType<ProviderRouter['run']>>;
  try {
    result = await deps.router.run(directorRequest({ scenes: input.scenes, style: input.style }), {
      projectId: input.projectId,
      action: 'auto-director',
    });
  } catch (err) {
    if (err instanceof ProviderError && err.code === 'canceled') {
      return { ok: false, error: { code: 'canceled', message: 'Cancelled' } };
    }
    log('auto director fell back to the built-in shot rules: ' + (err instanceof Error ? err.message : String(err)));
    const local = directHeuristically(deps, input);
    return {
      ok: true,
      value: {
        shots: local.shots,
        skipped: local.skipped,
        call: {
          offeringId: '',
          provider: 'built-in',
          model: 'shot-rules',
          attempts: 0,
          durationMs: 0,
          cost: { estimated: 0, actual: 0, currency: 'USD' },
        },
      },
    };
  }

  const parsed = parseDirectorAnswer(extractJsonObject(result.asset.text ?? ''), fallbackFor);
  if (parsed.length === 0) {
    log('auto director answer had no usable shots; using the built-in shot rules');
  }
  const merged = mergeShots(deps, {
    projectId: input.projectId,
    scenes: input.scenes,
    fromModel: parsed,
    source: parsed.length ? 'model' : 'auto',
  });

  return { ok: true, value: { shots: merged.shots, skipped: merged.skipped, call: callInfo(result) } };
}

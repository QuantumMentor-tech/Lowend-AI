// CostEstimator: the single place that turns an AI action into a pre-call price
// estimate. It reuses the same request builders the service uses.
import type { AiAction, AiEstimate, CostEstimate, ScriptWriterInput } from '../../shared/providers';
import type { DirectorSceneInput } from '../../shared/shots';
import type { ProviderRouter } from '../providers/router';
import { DEFAULT_RETRY_POLICY } from '../providers/errors';
import type { ProviderRequest } from '../providers/types';
import {
  explainerWriterRequest,
  hookDoctorRequest,
  improveScriptRequest,
  rhymeWriterRequest,
  scriptWriterRequest,
} from '../ai/requests';
import { directorRequest } from '../shots/prompt';

const EMPTY: CostEstimate = { amount: 0, currency: 'USD', breakdown: [] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNumber(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** Scenes as the director request builder needs them; unknown fields degrade. */
function directorScenes(value: unknown): DirectorSceneInput[] {
  if (!Array.isArray(value)) return [];
  const out: DirectorSceneInput[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const idx = asNumber(entry.idx, out.length);
    const dialogue = Array.isArray(entry.dialogue)
      ? entry.dialogue.filter(isRecord).map((line) => ({
          speaker: asString(line.speaker),
          text: asString(line.text),
        }))
      : [];
    out.push({
      idx,
      chapter: asString(entry.chapter),
      narration: asString(entry.narration),
      dialogue,
      imgPrompt: asString(entry.imgPrompt),
      ...(typeof entry.durationSec === 'number' ? { durationSec: entry.durationSec } : {}),
    });
  }
  return out;
}

export function requestForAction(action: AiAction, input: unknown): ProviderRequest {
  const raw = isRecord(input) ? input : {};
  const script = asString(raw.script);
  switch (action) {
    case 'script-writer':
      return scriptWriterRequest({
        projectId: asString(raw.projectId, 'default'),
        topic: asString(raw.topic),
        minutes: typeof raw.minutes === 'number' ? raw.minutes : 5,
        tone: asString(raw.tone, 'warm'),
        facts: raw.facts === 'fiction' ? 'fiction' : 'facts',
        storyConstraint: asString(raw.storyConstraint).trim().slice(0, 1000) || undefined,
        presetId: asString(raw.presetId) || undefined,
        mode: asString(raw.mode) || undefined,
      } satisfies ScriptWriterInput);
    case 'hook-doctor':
      return hookDoctorRequest(script);
    case 'improve-script':
      return improveScriptRequest(script, asString(raw.instructions));
    case 'auto-director': {
      const scenes = directorScenes(raw.scenes);
      // An empty scene list still prices the system prompt, so the UI can show a
      // number before the storyboard exists instead of a misleading zero.
      return directorRequest({ scenes, style: asString(raw.style) || undefined });
    }
    case 'rhyme-writer':
      return rhymeWriterRequest({
        topic: asString(raw.topic),
        minutes: asNumber(raw.minutes, 1),
        tone: asString(raw.tone, 'playful'),
        linesPerPicture: asNumber(raw.linesPerPicture, 2),
      });
    case 'explainer-writer':
      return explainerWriterRequest({
        topic: asString(raw.topic),
        minutes: asNumber(raw.minutes, 3),
        tone: asString(raw.tone, 'clear'),
        style: asString(raw.style) || undefined,
      });
    default:
      return hookDoctorRequest(script);
  }
}

export class CostEstimator {
  constructor(private readonly router: ProviderRouter) {}

  estimate(action: AiAction, input: unknown): AiEstimate {
    try {
      const request = requestForAction(action, input);
      const result = this.router.estimate(request, { action });
      if (!result.available || !result.offering || !result.estimate) {
        return {
          action,
          offeringId: null,
          provider: null,
          model: null,
          estimate: EMPTY,
          available: false,
          reason: result.reason,
        };
      }
      return {
        action,
        offeringId: result.offering.id,
        provider: result.offering.provider,
        model: result.offering.model,
        estimate: {
          ...result.estimate,
          low: result.estimate.amount,
          high: result.estimate.amount * DEFAULT_RETRY_POLICY.maxAttempts,
          note: `${result.estimate.note ?? ''}${result.estimate.note ? ' ' : ''}Range assumes up to ${DEFAULT_RETRY_POLICY.maxAttempts} attempts including retries.`.trim(),
        },
        available: true,
      };
    } catch (err) {
      return {
        action,
        offeringId: null,
        provider: null,
        model: null,
        estimate: EMPTY,
        available: false,
        reason: err instanceof Error ? err.message : String(err),
      };
    }
  }
}

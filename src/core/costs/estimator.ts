// CostEstimator: the single place that turns an AI action into a pre-call price
// estimate. It reuses the same request builders the service uses.
import type { AiAction, AiEstimate, CostEstimate, ScriptWriterInput } from '../../shared/providers';
import type { ProviderRouter } from '../providers/router';
import type { ProviderRequest } from '../providers/types';
import { hookDoctorRequest, improveScriptRequest, scriptWriterRequest } from '../ai/requests';

const EMPTY: CostEstimate = { amount: 0, currency: 'USD', breakdown: [] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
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
        presetId: asString(raw.presetId) || undefined,
        mode: asString(raw.mode) || undefined,
      } satisfies ScriptWriterInput);
    case 'hook-doctor':
      return hookDoctorRequest(script);
    case 'improve-script':
      return improveScriptRequest(script, asString(raw.instructions));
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
        estimate: result.estimate,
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

import type { HookDoctorInput, HookDoctorResult, HookReport, HookSuggestion } from '../../shared/providers';
import type { ProviderRouter } from '../providers/router';
import { ProviderError } from '../providers/errors';
import { extractJsonObject } from './json';
import { hookDoctorRequest } from './requests';

function asStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && v.trim() !== '') : [];
}

function asHooks(value: unknown): HookSuggestion[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((raw) => {
      if (!raw || typeof raw !== 'object') return null;
      const obj = raw as Record<string, unknown>;
      const text = typeof obj.text === 'string' ? obj.text.trim() : '';
      if (!text) return null;
      return { text, why: typeof obj.why === 'string' ? obj.why.trim() : '' };
    })
    .filter((h): h is HookSuggestion => h !== null);
}

/** Validate a model's hook report; throws a normalised error when unusable. */
export function parseHookReport(raw: unknown, provider: string): HookReport {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  if (!obj) {
    throw new ProviderError({
      code: 'bad_request',
      provider,
      message: 'The model did not return a JSON hook report',
    });
  }
  const scoreRaw = typeof obj.score === 'number' ? obj.score : Number(obj.score);
  if (!Number.isFinite(scoreRaw)) {
    throw new ProviderError({ code: 'bad_request', provider, message: 'The hook report has no numeric score' });
  }
  const hooks = asHooks(obj.hooks);
  if (hooks.length === 0) {
    throw new ProviderError({ code: 'bad_request', provider, message: 'The hook report has no suggestions' });
  }
  return {
    score: Math.max(0, Math.min(100, Math.round(scoreRaw))),
    verdict: typeof obj.verdict === 'string' ? obj.verdict.trim() : '',
    issues: asStrings(obj.issues),
    hooks,
  };
}

export async function runHookDoctor(router: ProviderRouter, input: HookDoctorInput): Promise<HookDoctorResult> {
  const result = await router.run(hookDoctorRequest(input.script), {
    projectId: input.projectId,
    action: 'hook-doctor',
  });
  const parsed = extractJsonObject(result.asset.text ?? '');
  const report = parseHookReport(parsed, result.provider);
  return {
    report,
    call: {
      offeringId: result.offeringId,
      provider: result.provider,
      model: result.model,
      attempts: result.attempts,
      durationMs: result.durationMs,
      cost: result.cost,
    },
  };
}

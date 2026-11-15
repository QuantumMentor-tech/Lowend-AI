// Built-in Script Writer: prompt -> DSL script -> Doctor -> one repair pass.
import type { CallInfo, ScriptWriterInput, WriteScriptResult } from '../../shared/providers';
import type { ProviderRouter } from '../providers/router';
import { ProviderError } from '../providers/errors';
import { stripFences } from './json';
import { repairRequest, scriptWriterRequest } from './requests';
import { validateScript, type ScriptValidation } from './validate';

const MAX_REPAIR_PROBLEMS = 25;

export interface ScriptWriterDeps {
  router: ProviderRouter;
}

/**
 * Generate a script from a topic. If the first answer does not pass the Script
 * Doctor, ask once for a repair and keep whichever result is valid (the repair
 * is preferred when it fixed something). Costs from both calls are summed.
 */
export async function writeScript(router: ProviderRouter, input: ScriptWriterInput): Promise<WriteScriptResult> {
  const first = await router.run(scriptWriterRequest(input), {
    projectId: input.projectId,
    action: 'script-writer',
  });

  let script = stripFences(first.asset.text ?? '');
  let validation: ScriptValidation = validateScript(script);
  let repaired = false;
  let repairNote: string | null = null;

  const cost = { ...first.cost };
  let attempts = first.attempts;
  let durationMs = first.durationMs;
  let provider = first.provider;
  let model = first.model;

  if (validation.problems.length > 0 && script.trim()) {
    repaired = true;
    try {
      const fix = await router.run(repairRequest(script, validation.problems.slice(0, MAX_REPAIR_PROBLEMS)), {
        projectId: input.projectId,
        action: 'script-writer-repair',
      });
      cost.estimated += fix.cost.estimated;
      cost.actual += fix.cost.actual;
      attempts += fix.attempts;
      durationMs += fix.durationMs;
      provider = fix.provider;
      model = fix.model;

      const fixed = stripFences(fix.asset.text ?? '');
      if (fixed.trim()) {
        script = fixed;
        validation = validateScript(fixed);
      }
      repairNote =
        validation.problems.length > 0
          ? `${validation.problems.length} format issue(s) remain after the automatic repair`
          : 'The automatic repair fixed every format issue';
    } catch (err) {
      if (err instanceof ProviderError && err.code === 'canceled') throw err;
      repairNote = `Automatic repair failed: ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  const call: CallInfo = {
    offeringId: first.offeringId,
    provider,
    model,
    attempts,
    durationMs,
    cost,
  };

  return { script, diagnostics: validation.diagnostics, repaired, repairNote, call };
}

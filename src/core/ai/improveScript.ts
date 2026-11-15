import type { ImproveScriptInput, ImproveScriptResult } from '../../shared/providers';
import type { ProviderRouter } from '../providers/router';
import { ProviderError } from '../providers/errors';
import { diffLines } from '../diff';
import { stripFences } from './json';
import { improveScriptRequest } from './requests';
import { validateScript } from './validate';

/**
 * Rewrite a script with the LLM. The caller shows the diff and decides whether
 * to apply it; nothing is patched automatically.
 */
export async function improveScript(router: ProviderRouter, input: ImproveScriptInput): Promise<ImproveScriptResult> {
  const result = await router.run(improveScriptRequest(input.script, input.instructions ?? ''), {
    projectId: input.projectId,
    action: 'improve-script',
  });
  const script = stripFences(result.asset.text ?? '');
  if (!script.trim()) {
    throw new ProviderError({
      code: 'bad_request',
      provider: result.provider,
      message: 'The model returned an empty script',
    });
  }
  const validation = validateScript(script);
  return {
    script,
    diff: diffLines(input.script, script),
    diagnostics: validation.diagnostics,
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

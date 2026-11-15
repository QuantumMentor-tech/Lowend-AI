import { runDoctor } from '../script';
import type { Diagnostic, ParsedScript } from '../script';
import type { DiagnosticInfo } from '../../shared/providers';
import type { ScriptProblem } from './prompts';

export interface ScriptValidation {
  parsed: ParsedScript;
  diagnostics: DiagnosticInfo[];
  problems: ScriptProblem[];
}

function isProblem(d: Diagnostic): boolean {
  if (d.severity === 'error' || d.severity === 'warning') return true;
  // A missing title is only "info" in the Doctor, but the format requires it.
  return d.code === 'missing-title';
}

export function toDiagnosticInfo(d: Diagnostic): DiagnosticInfo {
  return { line: d.line, severity: d.severity, code: d.code, message: d.message, detail: d.detail };
}

/** Parse + Doctor, then decide which findings block a generated script. */
export function validateScript(script: string): ScriptValidation {
  const { parsed, diagnostics } = runDoctor(script);
  const problems: ScriptProblem[] = diagnostics.filter(isProblem).map((d) => ({
    line: d.line,
    code: d.code,
    message: d.message,
    detail: d.detail,
  }));
  if (parsed.scenes.length === 0) {
    problems.push({ line: 0, code: 'no-scenes', message: 'The script produced no scenes' });
  }
  return { parsed, diagnostics: diagnostics.map(toDiagnosticInfo), problems };
}

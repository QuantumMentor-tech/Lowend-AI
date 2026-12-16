import { useEffect, useMemo, useState } from 'react';
import { checkPromptContentGuard } from '../../core/compliance/content-guard';
import type { TagLintReport } from '../../shared/libraries';
import { getApi } from '../lib/bridge';

export interface PromptTagLinterProps {
  prompt: string;
  projectId?: string | null;
  declarations?: { name: string; type: 'character' | 'place' }[];
  onRewrite?: (nextPrompt: string) => void;
}

/**
 * Live @tag linter badge bar for any prompt editor.
 * Checks @tag handles against the Consistency Library and offers one-click
 * rewrites when an alias points to a renamed canonical @tag.
 */
export default function PromptTagLinter({ prompt, projectId, declarations, onRewrite }: PromptTagLinterProps) {
  const [report, setReport] = useState<TagLintReport | null>(null);
  const contentGuard = useMemo(() => checkPromptContentGuard(prompt), [prompt]);

  useEffect(() => {
    if (!prompt.includes('@')) {
      setReport(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void getApi()
        .consistency.lint({ prompt, projectId, declarations })
        .then((res) => {
          if (!cancelled) setReport(res);
        })
        .catch(() => {
          if (!cancelled) setReport(null);
        });
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [prompt, projectId, declarations]);

  if ((!report || report.matches.length === 0) && !contentGuard.flagged) return null;

  const rewrite = async (fromTag: string, toTag: string) => {
    if (!onRewrite) return;
    const next = await getApi().consistency.rewriteTag({ prompt, fromTag, toTag });
    onRewrite(next);
  };

  return (
    <div className="mt-1.5 space-y-1.5">
      {contentGuard.flagged && (
        <div
          data-testid="prompt-content-guard"
          className="rounded-lg border border-warning/40 bg-warning/10 px-2.5 py-1.5 text-[11px] text-warning"
        >
          <span className="font-medium">Content guard: </span>
          {contentGuard.warnings.map((w) => w.message).join(' ')}
        </div>
      )}
      {report && report.matches.length > 0 && (
        <div
          data-testid="prompt-tag-linter"
          className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border/70 bg-surface-raised/60 px-2.5 py-1.5 text-[11px]"
        >
      <span className="font-medium text-text-muted">Tags:</span>
      {report.matches.map((m, i) => {
        if (m.status === 'resolved') {
          return (
            <span
              key={`${m.rawTag}-${i}`}
              className="rounded-md bg-success/15 px-1.5 py-0.5 text-success"
              title={`${m.entityName ?? ''} (${m.entityType ?? ''})`}
            >
              {m.canonicalTag} · {m.entityName}
            </span>
          );
        }
        if (m.status === 'alias' && m.canonicalTag) {
          return (
            <span
              key={`${m.rawTag}-${i}`}
              className="inline-flex items-center gap-1 rounded-md bg-warning/15 px-1.5 py-0.5 text-warning"
            >
              <span>
                {m.rawTag} → {m.canonicalTag}
              </span>
              {onRewrite && (
                <button
                  type="button"
                  onClick={() => void rewrite(m.rawTag, m.canonicalTag!)}
                  className="underline hover:opacity-80"
                >
                  Update
                </button>
              )}
            </span>
          );
        }
        return (
          <span
            key={`${m.rawTag}-${i}`}
            className="rounded-md bg-danger/15 px-1.5 py-0.5 text-danger"
            title={m.suggestion}
          >
            {m.rawTag} ({m.status === 'ambiguous' ? 'ambiguous' : 'unknown'})
          </span>
        );
      })}
        </div>
      )}
    </div>
  );
}

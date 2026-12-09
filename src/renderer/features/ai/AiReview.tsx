import { useState } from 'react';
import type { HookDoctorResult, ImproveScriptResult } from '../../../shared/providers';
import { formatUsd } from '../../../core/providers/pricing';
import { getApi } from '../../lib/bridge';
import { t } from '../../i18n';
import Button from '../../components/Button';
import { Card, CardTitle } from '../../components/Page';
import { useAiEstimate } from '../../hooks/useAiEstimate';
import CostBadge from './CostBadge';

const FIELD =
  'mt-1 w-full rounded-lg border border-border bg-white px-3 py-1.5 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/30 dark:border-border dark:bg-surface dark:text-text';

interface Props {
  projectId: string;
  script: string;
  onApplyScript(script: string): void;
}

export default function AiReview({ projectId, script, onApplyScript }: Props) {
  const [panel, setPanel] = useState<'none' | 'hook' | 'improve'>('none');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hook, setHook] = useState<HookDoctorResult | null>(null);
  const [improvement, setImprovement] = useState<ImproveScriptResult | null>(null);
  const [instructions, setInstructions] = useState('');
  const [copied, setCopied] = useState<number | null>(null);

  const hookEstimate = useAiEstimate('hook-doctor', { projectId, script });
  const improveEstimate = useAiEstimate('improve-script', { projectId, script, instructions });

  const checkHook = async () => {
    setPanel('hook');
    setBusy(true);
    setError(null);
    setHook(null);
    try {
      const res = await getApi().ai.hookDoctor({ projectId, script });
      if (!res.ok) setError(res.error.message);
      else setHook(res.value);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('hook.error'));
    } finally {
      setBusy(false);
    }
  };

  const improve = async () => {
    setPanel('improve');
    setBusy(true);
    setError(null);
    setImprovement(null);
    try {
      const res = await getApi().ai.improveScript({ projectId, script, instructions });
      if (!res.ok) setError(res.error.message);
      else setImprovement(res.value);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('improve.error'));
    } finally {
      setBusy(false);
    }
  };

  const copyHook = async (text: string, index: number) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(index);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      setError(t('hook.copyFailed'));
    }
  };

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <CardTitle>{t('ai.reviewTitle')}</CardTitle>
          <p className="mt-1 max-w-2xl text-xs text-text-muted">{t('ai.reviewLede')}</p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <Button
            data-testid="hook-check"
            onClick={() => void checkHook()}
            disabled={busy || !script.trim() || hookEstimate?.available === false}
          >
            {t('hook.check')}
          </Button>
          <CostBadge estimate={hookEstimate} testId="cost-badge-hook" />
        </div>
        <div className="flex items-center gap-2">
          <Button
            data-testid="improve-run"
            onClick={() => void improve()}
            disabled={busy || !script.trim() || improveEstimate?.available === false}
          >
            {t('improve.run')}
          </Button>
          <CostBadge estimate={improveEstimate} testId="cost-badge-improve" />
        </div>
      </div>

      {error && (
        <p
          role="alert"
          data-testid="ai-review-error"
          className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger dark:bg-danger/10 dark:text-danger"
        >
          {error}
        </p>
      )}

      {panel === 'hook' && busy && <p className="mt-3 text-xs text-text-muted">{t('hook.checking')}</p>}

      {hook && (
        <div data-testid="hook-result" className="mt-4 rounded-lg border border-border p-3 dark:border-border">
          <div className="flex items-center gap-3">
            <span className="text-2xl font-semibold tabular-nums">{hook.report.score}</span>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-raised dark:bg-surface-raised">
              <div
                className={`h-full rounded-full ${hook.report.score >= 70 ? 'bg-success/100' : hook.report.score >= 40 ? 'bg-warning' : 'bg-danger/100'}`}
                style={{ width: `${hook.report.score}%` }}
              />
            </div>
          </div>
          <p className="mt-2 text-sm text-text">{hook.report.verdict}</p>

          {hook.report.issues.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-xs text-text-muted">
              {hook.report.issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          )}

          <ul className="mt-3 grid gap-2">
            {hook.report.hooks.map((suggestion, index) => (
              <li key={index} className="rounded-lg bg-surface-raised p-2 text-xs dark:bg-surface/60">
                <p className="font-medium text-text dark:text-text">{suggestion.text}</p>
                {suggestion.why && <p className="mt-0.5 text-text-muted">{suggestion.why}</p>}
                <button
                  type="button"
                  onClick={() => void copyHook(suggestion.text, index)}
                  className="mt-1 text-[11px] font-medium text-primary hover:underline dark:text-primary"
                >
                  {copied === index ? t('hook.copied') : t('hook.copy')}
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] text-text-muted">
            {t('ai.providerLine', { provider: hook.call.provider, model: hook.call.model })} ·{' '}
            {t('ai.actualCost', { amount: formatUsd(hook.call.cost.actual) })}
          </p>
        </div>
      )}

      {panel === 'improve' && (
        <div className="mt-4">
          <label className="flex flex-col text-[11px] uppercase tracking-wide text-text-muted">
            {t('improve.instructions')}
            <input
              type="text"
              className={FIELD}
              value={instructions}
              placeholder={t('improve.instructionsPlaceholder')}
              onChange={(e) => setInstructions(e.target.value)}
            />
          </label>

          {busy && <p className="mt-3 text-xs text-text-muted">{t('improve.running')}</p>}

          {improvement && (
            <div data-testid="improve-result" className="mt-3">
              <p className="text-[11px] uppercase tracking-wide text-text-muted">
                {t('improve.preview')}
              </p>
              <div
                data-testid="improve-diff"
                className="mt-1 max-h-72 overflow-auto rounded-lg border border-border bg-surface-raised p-2 font-mono text-[11px] leading-5 dark:border-border dark:bg-surface"
              >
                {improvement.diff.map((line, index) => (
                  <div
                    key={index}
                    data-type={line.type}
                    className={
                      line.type === 'add'
                        ? 'whitespace-pre-wrap bg-success/10 text-success dark:text-success'
                        : line.type === 'del'
                          ? 'whitespace-pre-wrap bg-danger/10 text-danger line-through dark:text-danger'
                          : 'whitespace-pre-wrap text-text-muted'
                    }
                  >
                    {line.type === 'add' ? '+ ' : line.type === 'del' ? '- ' : '  '}
                    {line.text || ' '}
                  </div>
                ))}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  data-testid="improve-apply"
                  onClick={() => {
                    onApplyScript(improvement.script);
                    setImprovement(null);
                    setPanel('none');
                  }}
                >
                  {t('improve.apply')}
                </Button>
                <Button
                  data-testid="improve-discard"
                  onClick={() => {
                    setImprovement(null);
                    setPanel('none');
                  }}
                >
                  {t('improve.discard')}
                </Button>
                <span className="text-[11px] text-text-muted">
                  {t('improve.stats', {
                    added: improvement.diff.filter((l) => l.type === 'add').length,
                    removed: improvement.diff.filter((l) => l.type === 'del').length,
                  })}{' '}
                  · {t('ai.actualCost', { amount: formatUsd(improvement.call.cost.actual) })}
                </span>
              </div>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

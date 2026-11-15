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
  'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';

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
          <p className="mt-1 max-w-2xl text-xs text-slate-500 dark:text-slate-400">{t('ai.reviewLede')}</p>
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
          className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-500/10 dark:text-rose-300"
        >
          {error}
        </p>
      )}

      {panel === 'hook' && busy && <p className="mt-3 text-xs text-slate-500">{t('hook.checking')}</p>}

      {hook && (
        <div data-testid="hook-result" className="mt-4 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <span className="text-2xl font-semibold tabular-nums">{hook.report.score}</span>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className={`h-full rounded-full ${hook.report.score >= 70 ? 'bg-emerald-500' : hook.report.score >= 40 ? 'bg-amber-400' : 'bg-rose-500'}`}
                style={{ width: `${hook.report.score}%` }}
              />
            </div>
          </div>
          <p className="mt-2 text-sm text-slate-700 dark:text-slate-200">{hook.report.verdict}</p>

          {hook.report.issues.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-xs text-slate-500 dark:text-slate-400">
              {hook.report.issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          )}

          <ul className="mt-3 grid gap-2">
            {hook.report.hooks.map((suggestion, index) => (
              <li key={index} className="rounded-lg bg-slate-50 p-2 text-xs dark:bg-slate-950/60">
                <p className="font-medium text-slate-800 dark:text-slate-100">{suggestion.text}</p>
                {suggestion.why && <p className="mt-0.5 text-slate-500 dark:text-slate-400">{suggestion.why}</p>}
                <button
                  type="button"
                  onClick={() => void copyHook(suggestion.text, index)}
                  className="mt-1 text-[11px] font-medium text-indigo-600 hover:underline dark:text-indigo-300"
                >
                  {copied === index ? t('hook.copied') : t('hook.copy')}
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] text-slate-400 dark:text-slate-500">
            {t('ai.providerLine', { provider: hook.call.provider, model: hook.call.model })} ·{' '}
            {t('ai.actualCost', { amount: formatUsd(hook.call.cost.actual) })}
          </p>
        </div>
      )}

      {panel === 'improve' && (
        <div className="mt-4">
          <label className="flex flex-col text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
            {t('improve.instructions')}
            <input
              type="text"
              className={FIELD}
              value={instructions}
              placeholder={t('improve.instructionsPlaceholder')}
              onChange={(e) => setInstructions(e.target.value)}
            />
          </label>

          {busy && <p className="mt-3 text-xs text-slate-500">{t('improve.running')}</p>}

          {improvement && (
            <div data-testid="improve-result" className="mt-3">
              <p className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
                {t('improve.preview')}
              </p>
              <div
                data-testid="improve-diff"
                className="mt-1 max-h-72 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-2 font-mono text-[11px] leading-5 dark:border-slate-800 dark:bg-slate-950"
              >
                {improvement.diff.map((line, index) => (
                  <div
                    key={index}
                    data-type={line.type}
                    className={
                      line.type === 'add'
                        ? 'whitespace-pre-wrap bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : line.type === 'del'
                          ? 'whitespace-pre-wrap bg-rose-500/10 text-rose-700 line-through dark:text-rose-300'
                          : 'whitespace-pre-wrap text-slate-500 dark:text-slate-400'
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
                <span className="text-[11px] text-slate-400 dark:text-slate-500">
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

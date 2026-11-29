// Hook check: a fixed rule set over the first seconds of the script. No key, no
// cost, the same answer every time — so it is safe to run on every edit and its
// score can be trusted as a writing aid rather than a verdict from a model.
import { useState } from 'react';
import type { HookAnalysis } from '../../../shared/hooks';
import { HOOK_WINDOW_SEC } from '../../../shared/hooks';
import { t } from '../../i18n';
import { getApi } from '../../lib/bridge';
import Button from '../../components/Button';
import { Card, CardTitle } from '../../components/Page';

const VERDICT_STYLE: Record<HookAnalysis['verdict'], string> = {
  weak: 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300',
  ok: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300',
  strong: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300',
};

export interface HookPanelProps {
  script: string;
  title: string;
}

export default function HookPanel({ script, title }: HookPanelProps) {
  const api = getApi();
  const [analysis, setAnalysis] = useState<HookAnalysis | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const check = async () => {
    setBusy(true);
    setError(null);
    try {
      setAnalysis(await api.hooks.analyze({ script, title }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('season.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <CardTitle>{t('hooks.title')}</CardTitle>
          <p className="mt-1 max-w-3xl text-xs text-slate-500 dark:text-slate-400">{t('hooks.lede')}</p>
        </div>
        <Button data-testid="hooks-check" disabled={busy || !script.trim()} onClick={() => void check()}>
          {busy ? t('hooks.checking') : t('hooks.check')}
        </Button>
      </div>

      {!script.trim() && (
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400" data-testid="hooks-empty">
          {t('hooks.empty')}
        </p>
      )}

      {error && (
        <p role="alert" className="mt-2 text-xs text-rose-600 dark:text-rose-300">
          {error}
        </p>
      )}

      {analysis && (
        <div data-testid="hooks-result" className="mt-3 grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              data-testid="hooks-score"
              data-score={analysis.score}
              className={`rounded-full px-2.5 py-1 text-xs font-medium ${VERDICT_STYLE[analysis.verdict]}`}
            >
              {t('hooks.score', { score: analysis.score })}
            </span>
            <span className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
              {t(`hooks.verdict.${analysis.verdict}`)} · {analysis.openingSec.toFixed(1)}s / {HOOK_WINDOW_SEC}s
            </span>
          </div>

          <div>
            <p className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
              {t('hooks.opening')}
            </p>
            <blockquote className="mt-1 border-l-2 border-slate-200 pl-3 text-sm italic text-slate-600 dark:border-slate-700 dark:text-slate-300">
              {analysis.opening}
            </blockquote>
          </div>

          <div>
            <p className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
              {t('hooks.signals')}
            </p>
            <ul data-testid="hooks-signals" className="mt-1 grid gap-1 text-xs">
              {analysis.signals.map((signal) => (
                <li
                  key={signal.id}
                  data-testid={`hooks-signal-${signal.id}`}
                  className="flex flex-wrap items-center gap-2"
                >
                  <span
                    className={
                      signal.positive
                        ? 'rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
                        : 'rounded-full bg-rose-50 px-2 py-0.5 text-[11px] text-rose-700 dark:bg-rose-500/10 dark:text-rose-300'
                    }
                  >
                    {signal.positive ? '+' : ''}
                    {signal.weight}
                  </span>
                  <span className="text-slate-700 dark:text-slate-200">{t(signal.labelKey)}</span>
                  {signal.evidence && (
                    <span className="min-w-0 flex-1 truncate text-slate-400 dark:text-slate-500">
                      {signal.evidence}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>

          {analysis.advice.length > 0 && (
            <div>
              <p className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
                {t('hooks.advice')}
              </p>
              <ul data-testid="hooks-advice" className="mt-1 list-disc pl-5 text-xs text-slate-600 dark:text-slate-300">
                {analysis.advice.map((line, index) => (
                  <li key={index}>{line}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

// Batch queue. Import a list, set a hard cost cap, and let the queue work through
// it. The cap is shown before anything starts, and an item that would cross it is
// skipped rather than started.
import { useCallback, useEffect, useState } from 'react';
import {
  MAX_BATCH_ITEMS,
  type BatchImportResult,
  type BatchItem,
  type BatchPlan,
  type BatchRunSettings,
  type BatchState,
} from '../../shared/batch';
import { formatUsd } from '../../core/providers/pricing';
import { t } from '../i18n';
import { getApi } from '../lib/bridge';
import Button from '../components/Button';
import { Card, CardTitle, PageHeader } from '../components/Page';

const FIELD =
  'rounded-lg border border-border bg-white px-2 py-1 text-xs dark:border-border dark:bg-surface dark:text-text';
const LABEL = 'text-[11px] uppercase tracking-wide text-text-muted';

type ImportFormat = 'txt' | 'csv' | 'json';

const FORMATS: ImportFormat[] = ['txt', 'csv', 'json'];

const STATUS_STYLE: Record<BatchItem['status'], string> = {
  queued: 'bg-surface-raised text-text-muted dark:bg-surface-raised dark:text-text-muted',
  running: 'bg-primary/10 text-primary dark:bg-primary/15 dark:text-primary',
  done: 'bg-success/10 text-success dark:bg-success/15 dark:text-success',
  failed: 'bg-danger/10 text-danger dark:bg-danger/15 dark:text-danger',
  skipped: 'bg-warning/10 text-warning dark:bg-warning/15 dark:text-warning',
};

export default function BatchPage() {
  const api = getApi();
  const [state, setState] = useState<BatchState | null>(null);
  const [plan, setPlan] = useState<BatchPlan | null>(null);
  const [format, setFormat] = useState<ImportFormat>('txt');
  const [text, setText] = useState('');
  const [parsed, setParsed] = useState<BatchImportResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const [next, nextPlan] = await Promise.all([api.batch.state(), api.batch.plan()]);
      setState(next);
      setPlan(nextPlan);
    } catch {
      setState(null);
      setPlan(null);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const parse = async () => {
    setBusy('parse');
    setMessage(null);
    try {
      setParsed(await api.batch.parse({ format, text }));
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : t('batch.importFailed') });
    } finally {
      setBusy(null);
    }
  };

  const importList = async () => {
    setBusy('import');
    setMessage(null);
    try {
      const result = await api.batch.import({ format, text });
      if (!result.ok || !result.state) {
        setMessage({ tone: 'error', text: result.error ?? t('batch.importFailed') });
        return;
      }
      setState(result.state);
      setParsed(null);
      setText('');
      setMessage({ tone: 'ok', text: t('batch.imported', { count: result.state.items.length }) });
      setPlan(await api.batch.plan());
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : t('batch.importFailed') });
    } finally {
      setBusy(null);
    }
  };

  const saveSettings = async (patch: Partial<BatchRunSettings>) => {
    const next = await api.batch.settings(patch);
    setState(next);
    setPlan(await api.batch.plan());
  };

  const start = async () => {
    setBusy('start');
    setMessage(null);
    const result = await api.batch.start();
    setBusy(null);
    if (!result.ok) {
      setMessage({ tone: 'error', text: result.error ?? t('batch.startFailed') });
      return;
    }
    await load();
  };

  const stop = async () => {
    await api.batch.stop();
    await load();
  };

  const remove = async (itemId: string) => {
    setState(await api.batch.remove(itemId));
    setPlan(await api.batch.plan());
  };

  const clear = async () => {
    setState(await api.batch.clear());
    setPlan(await api.batch.plan());
  };

  const items = state?.items ?? [];
  const settings = state?.settings;
  const running = state?.running ?? false;

  return (
    <div>
      <PageHeader title={t('page.batch.title')} lede={t('page.batch.lede', { max: MAX_BATCH_ITEMS })} />

      {message && (
        <p
          role="status"
          data-testid="batch-message"
          className={
            message.tone === 'ok'
              ? 'mb-4 rounded-lg bg-success/10 px-3 py-2 text-xs text-success dark:bg-success/10 dark:text-success'
              : 'mb-4 rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger dark:bg-danger/10 dark:text-danger'
          }
        >
          {message.text}
        </p>
      )}

      <div className="studio-queue">
        <Card>
          <CardTitle>{t('batch.importTitle')}</CardTitle>
          <p className="mt-1 max-w-3xl text-xs text-text-muted">{t('batch.importLede')}</p>

          <div className="mt-3 flex flex-wrap items-center gap-3">
            <div
              className="inline-flex rounded-lg border border-border p-1 dark:border-border"
              role="group"
              aria-label={t('batch.format')}
            >
              {FORMATS.map((value) => (
                <button
                  key={value}
                  type="button"
                  data-testid={`batch-format-${value}`}
                  aria-pressed={format === value}
                  onClick={() => setFormat(value)}
                  className={
                    format === value
                      ? 'rounded-md bg-primary/100 px-2.5 py-1 text-xs font-medium text-white'
                      : 'rounded-md px-2.5 py-1 text-xs text-text-muted'
                  }
                >
                  {t(`batch.format.${value}`)}
                </button>
              ))}
            </div>
            <span className="flex-1" />
            <Button data-testid="batch-parse" disabled={busy !== null || !text.trim()} onClick={() => void parse()}>
              {t('batch.parse')}
            </Button>
            <Button
              variant="primary"
              data-testid="batch-import"
              disabled={busy !== null || !text.trim()}
              onClick={() => void importList()}
            >
              {t('batch.import')}
            </Button>
          </div>

          <label className="mt-3 flex flex-col">
            <span className={LABEL}>{t('batch.paste')}</span>
            <textarea
              rows={8}
              spellCheck={false}
              data-testid="batch-text"
              className={`mt-1 w-full rounded-lg border border-border bg-white px-3 py-1.5 font-mono text-[13px] leading-relaxed text-text outline-none focus:border-primary focus:ring-2 focus:ring-primary/30 dark:border-border dark:bg-surface dark:text-text`}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>

          {parsed && (
            <div className="mt-3 text-xs" data-testid="batch-parsed">
              <p className="text-text-muted">
                {t('batch.parsed', { count: parsed.items.length })}
                {parsed.truncated && ' · ' + t('batch.truncated', { max: MAX_BATCH_ITEMS })}
              </p>
              {parsed.issues.length > 0 && (
                <div className="mt-2">
                  <p className={LABEL}>{t('batch.issues')}</p>
                  <ul className="mt-1 list-disc pl-5 text-[11px] text-warning dark:text-warning">
                    {parsed.issues.map((issue, index) => (
                      <li key={index}>
                        {issue.row > 0 ? `${issue.row}: ` : ''}
                        {issue.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </Card>

        {settings && (
          <Card>
            <CardTitle>{t('batch.settingsTitle')}</CardTitle>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <label className="flex flex-col">
                <span className={LABEL}>{t('batch.cap')}</span>
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  data-testid="batch-cap"
                  className={FIELD + ' mt-1 w-24'}
                  value={settings.costCapUsd}
                  onChange={(e) => void saveSettings({ costCapUsd: Number(e.target.value) || 0 })}
                />
              </label>
              <label className="flex flex-col">
                <span className={LABEL}>{t('batch.startAt')}</span>
                <input
                  type="time"
                  data-testid="batch-start-at"
                  className={FIELD + ' mt-1'}
                  value={settings.startAt}
                  onChange={(e) => void saveSettings({ startAt: e.target.value })}
                />
              </label>
              <label className="flex flex-col">
                <span className={LABEL}>{t('batch.stopAt')}</span>
                <input
                  type="time"
                  data-testid="batch-stop-at"
                  className={FIELD + ' mt-1'}
                  value={settings.stopAt}
                  onChange={(e) => void saveSettings({ stopAt: e.target.value })}
                />
              </label>
              <label className="flex flex-col">
                <span className={LABEL}>{t('batch.failures')}</span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  data-testid="batch-failures"
                  className={FIELD + ' mt-1 w-16'}
                  value={settings.maxConsecutiveFailures}
                  onChange={(e) =>
                    void saveSettings({ maxConsecutiveFailures: Math.max(1, Number(e.target.value) || 1) })
                  }
                />
              </label>
            </div>
            <p className="mt-2 text-[11px] text-text-muted">{t('batch.capHint')}</p>
          </Card>
        )}

        <Card className="studio-span">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle>{t('batch.planTitle')}</CardTitle>
              {plan && (
                <p className="mt-1 text-xs text-text-muted" data-testid="batch-plan-summary">
                  {t('batch.run', { count: plan.runCount })} · {t('batch.skip', { count: plan.skipCount })} ·{' '}
                  {t('batch.projected', {
                    amount: formatUsd(plan.projectedUsd),
                    cap: formatUsd(plan.capUsd),
                  })}
                  {state ? ' · ' + t('batch.spent', { amount: formatUsd(state.spentUsd) }) : ''}
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Button
                variant="primary"
                data-testid="batch-start"
                disabled={running || busy !== null || items.length === 0}
                onClick={() => void start()}
              >
                {t('batch.start')}
              </Button>
              <Button data-testid="batch-stop" disabled={!running} onClick={() => void stop()}>
                {t('batch.stop')}
              </Button>
              <Button
                variant="danger"
                data-testid="batch-clear"
                disabled={running || items.length === 0}
                onClick={() => void clear()}
              >
                {t('batch.clear')}
              </Button>
            </div>
          </div>

          {running && (
            <p
              data-testid="batch-running"
              className="mt-2 rounded-lg bg-primary/10 px-3 py-2 text-xs text-primary dark:bg-primary/10 dark:text-primary"
            >
              {t('batch.running')}
            </p>
          )}

          {plan && plan.warnings.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-[11px] text-warning dark:text-warning">
              {plan.warnings.map((warning, index) => (
                <li key={index}>{warning}</li>
              ))}
            </ul>
          )}

          {items.length === 0 ? (
            <p className="mt-3 text-sm text-text-muted">{t('batch.empty')}</p>
          ) : (
            <ol className="mt-3 divide-y divide-border text-xs dark:divide-border" data-testid="batch-items">
              {items.map((item) => {
                const entry = plan?.entries.find((row) => row.itemId === item.id);
                return (
                  <li key={item.id} data-testid={`batch-item-${item.id}`} className="py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_STYLE[item.status]}`}
                        data-testid={`batch-status-${item.id}`}
                        data-status={item.status}
                      >
                        {t(`batch.status.${item.status}`)}
                      </span>
                      <span className="min-w-0 flex-1 truncate font-medium text-text">
                        {item.title}
                      </span>
                      <span className="rounded-full bg-surface-raised px-2 py-0.5 text-[11px] text-text-muted dark:bg-surface-raised dark:text-text-muted">
                        {t(`format.${item.format}.label`)}
                      </span>
                      <span className="font-mono text-[11px] text-text-muted">
                        {entry ? t('batch.estimate', { amount: formatUsd(entry.estimateUsd) }) : ''}
                      </span>
                      <button
                        type="button"
                        data-testid={`batch-remove-${item.id}`}
                        disabled={running || item.status === 'running'}
                        onClick={() => void remove(item.id)}
                        className="rounded border border-border px-1.5 py-0.5 text-[11px] disabled:opacity-40 dark:border-border"
                      >
                        {t('batch.remove')}
                      </button>
                    </div>
                    {entry && entry.action === 'skip' && (
                      <p className="mt-1 text-[11px] text-text-muted">{entry.reason}</p>
                    )}
                    {item.error && <p className="mt-1 text-[11px] text-danger dark:text-danger">{item.error}</p>}
                  </li>
                );
              })}
            </ol>
          )}
        </Card>
      </div>
    </div>
  );
}

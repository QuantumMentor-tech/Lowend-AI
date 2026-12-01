import { useEffect, useState } from 'react';
import type { StorageSnapshot } from '../../../shared/paths';
import { getApi } from '../../lib/bridge';
import { t } from '../../i18n';
import Button from '../../components/Button';
import { Icon } from '../../components/Icon';
import { formatBytes } from './format';

/**
 * Asks once, before the first build, where the big files should live. The
 * answer is saved as the bootstrap pointer; the app keeps using the folder it
 * already booted from until the next start.
 */
export default function FirstRunDialog() {
  const api = getApi();
  const [snapshot, setSnapshot] = useState<StorageSnapshot | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let mounted = true;
    api.storage
      .snapshot()
      .then((next) => {
        if (mounted) setSnapshot(next);
      })
      .catch(() => {
        if (mounted) setSnapshot(null);
      });
    return () => {
      mounted = false;
    };
  }, [api]);

  if (done || !snapshot || !snapshot.firstRun) return null;

  const choose = async () => {
    const result = await api.storage.chooseRoot();
    if (result.canceled || !result.path) return;
    setChosen(result.path);
    setError(null);
  };

  const finish = async (root: string | null) => {
    setSaving(true);
    try {
      const result = await api.storage.completeFirstRun(root);
      if (!result.ok) {
        setError(result.error ?? t('settings.saveFailed'));
        return;
      }
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="first-run-title"
      data-testid="first-run"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start gap-3">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-indigo-500 text-white">
            <Icon name="folder" className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 id="first-run-title" className="text-base font-semibold">
              {t('firstRun.title')}
            </h2>
            <p className="mt-1 text-sm leading-6 text-slate-500 dark:text-slate-400">{t('firstRun.body')}</p>
          </div>
        </div>

        <dl className="mt-4 space-y-2 rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-950">
          <div>
            <dt className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">{t('storage.defaultRoot')}</dt>
            <dd className="break-all font-mono text-slate-600 dark:text-slate-300">{snapshot.defaultRoot}</dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">{t('storage.total')}</dt>
            <dd className="font-mono text-slate-600 dark:text-slate-300">{formatBytes(snapshot.totalBytes)}</dd>
          </div>
        </dl>

        {chosen && (
          <p data-testid="first-run-chosen" className="mt-3 break-all rounded-lg bg-indigo-50 px-3 py-2 font-mono text-xs text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300">
            {t('firstRun.chosen', { path: chosen })}
          </p>
        )}
        {error && (
          <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
            {error}
          </p>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          <Button data-testid="first-run-choose" variant="ghost" onClick={() => void choose()}>
            {t('firstRun.choose')}
          </Button>
          <Button
            data-testid="first-run-default"
            variant="ghost"
            onClick={() => void finish(null)}
            disabled={saving}
          >
            {t('firstRun.default')}
          </Button>
          <Button
            data-testid="first-run-continue"
            variant="primary"
            onClick={() => void finish(chosen)}
            disabled={saving || !chosen}
          >
            {t('firstRun.keep')}
          </Button>
        </div>
        <p className="mt-3 text-right text-[11px] text-slate-400 dark:text-slate-500">{t('firstRun.hint')}</p>
      </div>
    </div>
  );
}

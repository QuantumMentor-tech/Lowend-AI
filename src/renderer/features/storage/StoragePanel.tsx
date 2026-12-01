import { useCallback, useEffect, useState } from 'react';
import type { DataFolderId, StorageSnapshot } from '../../../shared/paths';
import { getApi } from '../../lib/bridge';
import { t } from '../../i18n';
import { Card, CardTitle } from '../../components/Page';
import Button from '../../components/Button';
import { Icon } from '../../components/Icon';
import { formatBytes } from './format';

const CAP_OPTIONS = [512 * 1024 * 1024, 1024 * 1024 * 1024, 2 * 1024 * 1024 * 1024, 5 * 1024 * 1024 * 1024, 10 * 1024 * 1024 * 1024];

export default function StoragePanel() {
  const api = getApi();
  const [snapshot, setSnapshot] = useState<StorageSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingRoot, setPendingRoot] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setSnapshot(await api.storage.snapshot());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [api]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const chooseRoot = async () => {
    const result = await api.storage.chooseRoot();
    if (result.canceled) return;
    if (!result.path) {
      setError('That folder cannot be used.');
      return;
    }
    setPendingRoot(result.path);
    setNotice(null);
  };

  const moveRoot = async () => {
    if (!pendingRoot) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.storage.moveRoot(pendingRoot);
      if (!result.ok) {
        setError(result.error ?? t('storage.moveFailed'));
        return;
      }
      setNotice(
        t('storage.moveDone', {
          files: String(result.copiedFiles ?? 0),
          size: formatBytes(result.copiedBytes ?? 0),
        }),
      );
      setPendingRoot(null);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const open = async (folder: DataFolderId) => {
    const result = await api.storage.open(folder);
    if (!result.ok) setError(t('settings.folderFailed'));
  };

  const clean = async () => {
    const result = await api.storage.cleanCache();
    if (!result.ok) {
      setError(result.error ?? t('storage.moveFailed'));
      return;
    }
    setNotice(t('storage.cleanDone', { size: formatBytes(result.freedBytes), files: String(result.removedFiles) }));
    await refresh();
  };

  const setCap = async (bytes: number) => {
    setSnapshot(await api.storage.setCacheCap(bytes));
  };

  const resetUsage = async () => {
    await api.storage.resetUsage();
    setNotice(t('storage.usageReset'));
    await refresh();
  };

  if (!snapshot) {
    return (
      <Card>
        <CardTitle>{t('storage.title')}</CardTitle>
        <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">{error ?? t('common.loading')}</p>
      </Card>
    );
  }

  return (
    <Card>
      <CardTitle>{t('storage.title')}</CardTitle>
      <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">{t('storage.lede')}</p>

      {error && (
        <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
          {error}
        </p>
      )}
      {notice && (
        <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
          {notice}
        </p>
      )}
      {snapshot.issues.length > 0 && (
        <div className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
          <p>{t('storage.issues')}</p>
          <ul className="mt-1 list-disc pl-5 text-xs">
            {snapshot.issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-4 rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <div className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">{t('storage.dataRoot')}</div>
            <p data-testid="data-root" className="break-all font-mono text-xs text-slate-700 dark:text-slate-200">
              {snapshot.dataRoot}
            </p>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">{t('storage.defaultRoot')}</div>
            <p className="break-all font-mono text-xs text-slate-500 dark:text-slate-400">{snapshot.defaultRoot}</p>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">{t('storage.appRoot')}</div>
            <p className="break-all font-mono text-xs text-slate-500 dark:text-slate-400">{snapshot.appRoot}</p>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">{t('storage.portable')}</div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {snapshot.portable ? t('storage.portableOn') : t('storage.portableOff')}
            </p>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button data-testid="storage-choose-root" onClick={() => void chooseRoot()}>
            <Icon name="folder" className="h-4 w-4" />
            {t('storage.changeRoot')}
          </Button>
          {pendingRoot && (
            <>
              <span className="break-all font-mono text-xs text-slate-500 dark:text-slate-400">{pendingRoot}</span>
              <Button data-testid="storage-move-root" onClick={() => void moveRoot()} disabled={busy}>
                {busy ? t('storage.moving') : t('storage.move')}
              </Button>
            </>
          )}
        </div>
        {pendingRoot && <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{t('storage.moveHint')}</p>}
      </div>

      <div className="mt-4 flex items-end justify-between gap-3">
        <div>
          <div className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">{t('storage.total')}</div>
          <p className="text-lg font-semibold">{formatBytes(snapshot.totalBytes)}</p>
        </div>
        <div>
          <label htmlFor="cache-cap" className="mb-1 block text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
            {t('storage.cacheCap')}
          </label>
          <select
            id="cache-cap"
            data-testid="cache-cap"
            value={snapshot.cacheCapBytes}
            onChange={(e) => void setCap(Number(e.target.value))}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            {CAP_OPTIONS.map((bytes) => (
              <option key={bytes} value={bytes}>
                {formatBytes(bytes)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{t('storage.cacheCapHint')}</p>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
              <th className="py-1 pr-3 font-medium">{t('storage.title')}</th>
              <th className="py-1 pr-3 font-medium">{t('settings.storage')}</th>
              <th className="py-1 pr-3 font-medium" />
            </tr>
          </thead>
          <tbody>
            {snapshot.folders.map((folder) => (
              <tr key={folder.id} className="border-t border-slate-100 dark:border-slate-800">
                <td className="py-1.5 pr-3">
                  <div className="font-medium">{t(`storage.folder.${folder.id}`)}</div>
                  <div className="break-all font-mono text-[11px] text-slate-400 dark:text-slate-500">{folder.path}</div>
                </td>
                <td className="whitespace-nowrap py-1.5 pr-3 text-slate-500 dark:text-slate-400">
                  {folder.exists ? (
                    <span data-testid={`storage-size-${folder.id}`}>
                      {formatBytes(folder.bytes)} · {folder.files} files
                    </span>
                  ) : (
                    <span className="text-slate-400 dark:text-slate-600">{t('storage.notCreated')}</span>
                  )}
                </td>
                <td className="whitespace-nowrap py-1.5 text-right">
                  <button
                    type="button"
                    data-testid={`storage-open-${folder.id}`}
                    onClick={() => void open(folder.id)}
                    className="rounded-md px-2 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-500/10"
                  >
                    {t('storage.openFolder')}
                  </button>
                  {folder.id === 'cache' && (
                    <button
                      type="button"
                      data-testid="storage-clean-cache"
                      onClick={() => void clean()}
                      className="ml-1 rounded-md px-2 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-500/10"
                    >
                      {t('storage.clean')}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-4 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-sm font-semibold">{t('storage.usage')}</div>
            <p className="text-xs text-slate-500 dark:text-slate-400">{t('storage.usageHint')}</p>
          </div>
          <Button data-testid="storage-reset-usage" variant="ghost" onClick={() => void resetUsage()}>
            {t('storage.resetUsage')}
          </Button>
        </div>
        <dl className="mt-3 grid grid-cols-3 gap-3 text-sm">
          <div>
            <dt className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">{t('storage.builds')}</dt>
            <dd data-testid="usage-builds" className="font-semibold">
              {snapshot.usage.builds}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">{t('storage.estimatedCost')}</dt>
            <dd data-testid="usage-cost" className="font-semibold">
              ${snapshot.usage.estimatedCostUsd.toFixed(2)}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">{t('storage.downloads')}</dt>
            <dd data-testid="usage-downloads" className="font-semibold">
              {snapshot.usage.downloads}
            </dd>
          </div>
        </dl>
      </div>
    </Card>
  );
}

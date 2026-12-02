import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ModelGroup, ModelsSnapshot, ModelProgress, HardwareTier } from '../../shared/models';
import { tierReason } from '../../core/models/catalog';
import { getApi } from '../lib/bridge';
import { t } from '../i18n';
import { Card, CardTitle, PageHeader } from '../components/Page';
import Button from '../components/Button';

const GROUPS: ModelGroup[] = [
  'core',
  'captions',
  'voice',
  'ai_text',
  'image_video_engine',
  'images',
  'video',
  'music',
];

export default function ModelsPage() {
  const api = getApi();
  const [snapshot, setSnapshot] = useState<ModelsSnapshot | null>(null);
  const [progress, setProgress] = useState<ModelProgress[]>([]);
  const [group, setGroup] = useState<ModelGroup | 'all'>('all');
  const [tier, setTier] = useState<HardwareTier | 'auto'>('auto');
  const [token, setToken] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState('');

  const refresh = useCallback(async () => {
    try {
      setSnapshot(await api.models.snapshot());
    } catch {
      /* keep previous */
    }
  }, [api]);

  useEffect(() => {
    void refresh();
    const unsubscribe = api.models.onProgress((next) => setProgress(next));
    return unsubscribe;
  }, [api, refresh]);

  const effectiveTier = tier === 'auto' ? (snapshot?.hardwareTier ?? 'cpu') : tier;
  const ramGb = useMemo(() => 16, []);
  const items = useMemo(
    () => (snapshot?.catalog.items ?? []).filter((item) => group === 'all' || item.group === group),
    [snapshot, group],
  );
  const active = new Map(progress.map((entry) => [entry.id, entry]));

  const run = async (id: string, action: () => Promise<{ ok: boolean; error?: string; warning?: string }>) => {
    setBusy(id);
    setMessage('');
    try {
      const result = await action();
      setMessage(result.warning ?? (result.ok ? t('models.done') : result.error ?? t('models.failed')));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy('');
      await refresh();
    }
  };

  return (
    <div>
      <PageHeader title={t('models.title')} lede={t('models.lede')} />

      {message && (
        <p role="status" className="mb-4 rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-700 dark:bg-slate-800 dark:text-slate-200">
          {message}
        </p>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label className="text-xs font-medium text-slate-500">
          {t('models.group')}{' '}
          <select
            aria-label={t('models.group')}
            className="ml-2 rounded-md border border-slate-300 bg-white px-2 py-1 text-sm dark:border-slate-700 dark:bg-slate-800"
            value={group}
            onChange={(event) => setGroup(event.target.value as ModelGroup | 'all')}
          >
            <option value="all">{t('models.allGroups')}</option>
            {GROUPS.map((id) => (
              <option key={id} value={id}>
                {t(`models.groups.${id}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-medium text-slate-500">
          {t('models.hardware')}{' '}
          <select
            aria-label={t('models.hardware')}
            className="ml-2 rounded-md border border-slate-300 bg-white px-2 py-1 text-sm dark:border-slate-700 dark:bg-slate-800"
            value={tier}
            onChange={(event) => setTier(event.target.value as HardwareTier | 'auto')}
          >
            <option value="auto">{t('models.auto')}</option>
            <option value="cpu">CPU</option>
            <option value="gpu4">4 GB GPU</option>
            <option value="gpu8">8 GB GPU</option>
            <option value="gpu16">16 GB GPU</option>
          </select>
        </label>
      </div>

      {snapshot?.issues.length ? (
        <p role="alert" className="mb-4 text-xs text-amber-600 dark:text-amber-400">
          {snapshot.issues.join(' · ')}
        </p>
      ) : null}

      {snapshot?.python && (
        <Card className="mb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>{t('models.pythonRuntime')}</CardTitle>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {snapshot.python.installed
                ? `${t('models.pythonInstalled')} · Python ${snapshot.python.version}`
                : t('models.pythonNotInstalled')}
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            {snapshot.python.gpu.supported
              ? `${t('models.pythonGpu')}: ${snapshot.python.gpu.name ?? 'NVIDIA'} · CUDA 12.4 / PyTorch`
              : t('models.pythonCpu')}
          </p>
          <p className="mt-1 break-all font-mono text-[11px] text-slate-400">{snapshot.python.runtimePath}</p>
          {snapshot.python.environments.map((env) => (
            <div
              key={env.engine}
              className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2 text-xs dark:border-slate-800"
            >
              <span>
                {env.label} · {env.state} · {env.pythonVersion ?? snapshot.python.version}
                {env.torchBackend ? ` · ${env.torchBackend}` : ''}
              </span>
              {env.packages.length > 0 && (
                <span className="font-mono text-[10px] text-slate-400">{env.packages.join(' · ')}</span>
              )}
              {(env.state === 'ready' || env.state === 'failed') && (
                <Button
                  variant="ghost"
                  onClick={() => void run(`repair-${env.engine}`, () => api.models.repairPython(env.engine))}
                  disabled={busy === `repair-${env.engine}`}
                >
                  {t('models.repairPython')}
                </Button>
              )}
            </div>
          ))}
        </Card>
      )}

      <div className="space-y-3">
        {items.map((item) => {
          const state = active.get(item.id);
          const reason = tierReason(item.tier, effectiveTier, ramGb);
          const env = item.python
            ? snapshot?.python.environments.find((entry) => entry.engine === item.python?.engine)
            : undefined;
          const disabled = Boolean(reason) || busy === item.id;
          return (
            <div key={item.id} data-testid={`model-${item.id}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <CardTitle>{item.name}</CardTitle>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {t(`models.groups.${item.group}`)} · {item.tier.toUpperCase()} · {item.sizeApprox ?? t('common.unknown')}
                  </p>
                  {item.license && <p className="text-xs text-slate-400">{item.license}</p>}
                  {item.notes && <p className="mt-1 text-xs text-slate-400">{item.notes}</p>}
                  {item.python && (
                    <p className="mt-1 text-xs text-slate-400">
                      {t('models.pythonEnv')}: {env?.state ?? 'absent'}
                      {env?.pythonVersion ? ` · Python ${env.pythonVersion}` : ''}
                      {env?.torchBackend ? ` · ${env.torchBackend}` : ''}
                    </p>
                  )}
                  {reason && <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">{reason}</p>}
                  {state?.error && <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">{state.error}</p>}
                  {state?.warning && <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">{state.warning}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {item.files[0]?.url && (
                    <Button variant="ghost" onClick={() => void api.models.checkUrl(item.files[0].url).then((result) => setMessage(result.ok ? t('models.linkOk') : result.message ?? t('models.failed')))}>
                      {t('models.checkLink')}
                    </Button>
                  )}
                  {item.files[0]?.url && (
                    <Button variant="ghost" onClick={() => void api.models.reportBrokenLink(item.files[0].url)}>
                      {t('models.reportBroken')}
                    </Button>
                  )}
                  {item.python && (env?.state === 'ready' || env?.state === 'failed') && (
                    <Button
                      variant="ghost"
                      onClick={() => void run(item.id, () => api.models.repairPython(item.python!.engine))}
                      disabled={disabled || Boolean(state && ['downloading', 'verifying'].includes(state.status))}
                    >
                      {t('models.repairPython')}
                    </Button>
                  )}
                  {state?.status === 'downloading' ? (
                    <>
                      <Button variant="ghost" onClick={() => void api.models.pause(item.id)} disabled={disabled}>
                        {t('models.pause')}
                      </Button>
                      <Button variant="ghost" onClick={() => void api.models.cancel(item.id)}>
                        {t('models.cancel')}
                      </Button>
                    </>
                  ) : state?.status === 'paused' ? (
                    <Button variant="ghost" onClick={() => void api.models.resume(item.id)}>
                      {t('models.resume')}
                    </Button>
                  ) : (
                    <Button
                      onClick={() => void run(item.id, () => api.models.download(item.id))}
                      disabled={disabled}
                    >
                      {state?.status === 'installed' ? t('models.redownload') : t('models.download')}
                    </Button>
                  )}
                </div>
              </div>
              {state && state.total > 0 && (
                <div className="mt-3">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                    <div className="h-full bg-indigo-500" style={{ width: `${state.percent}%` }} />
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">
                    {state.percent}% · {state.speedBps ? `${Math.round(state.speedBps / 1024)} KB/s` : '—'}
                  </p>
                </div>
              )}
              {state?.stage && (
                <div className="mt-3 rounded-lg bg-slate-950 p-2" data-testid={`python-log-${item.id}`}>
                  <p className="text-[11px] font-medium text-slate-300">{state.stage}</p>
                  {state.log && state.log.length > 0 && (
                    <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-all text-[10px] leading-4 text-slate-400">
                      {state.log.slice(-14).join('\n')}
                    </pre>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>{t('models.folders')}</CardTitle>
          <div className="mt-3 space-y-2">
            {GROUPS.map((id) => (
              <div key={id} className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-500">{t(`models.groups.${id}`)}</span>
                <span className="flex items-center gap-2">
                  <span className="max-w-[220px] truncate font-mono text-slate-400">{snapshot?.folders[id] ?? '—'}</span>
                  <Button
                    variant="ghost"
                    onClick={() => void api.models.chooseFolder(id).then((result) => { if (!result.canceled) void refresh(); })}
                  >
                    {t('models.choose')}
                  </Button>
                </span>
              </div>
            ))}
            <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-2 text-xs dark:border-slate-800">
              <span className="text-slate-500">{t('models.comfyUi')}</span>
              <span className="flex items-center gap-2">
                <span className="max-w-[220px] truncate font-mono text-slate-400">{snapshot?.comfyUiPath || '—'}</span>
                <Button
                  variant="ghost"
                  onClick={() => void api.models.chooseFolder('all').then((result) => { if (result.path) { void api.models.setComfyUiPath(result.path); void refresh(); } })}
                >
                  {t('models.choose')}
                </Button>
              </span>
            </div>
            <Button
              variant="default"
              onClick={() => void run('comfy', () => api.models.configureComfyPaths())}
              disabled={busy === 'comfy'}
            >
              {t('models.configureComfy')}
            </Button>
          </div>
        </Card>

        <Card>
          <CardTitle>{t('models.hfToken')}</CardTitle>
          <p className="mt-2 text-xs leading-5 text-slate-500 dark:text-slate-400">{t('models.hfTokenHint')}</p>
          <div className="mt-3 flex gap-2">
            <input
              type="password"
              aria-label={t('models.hfToken')}
              value={token}
              onChange={(event) => setToken(event.target.value)}
              placeholder="hf_..."
              className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
            <Button
              onClick={() => void run('token', async () => {
                const result = await api.models.setHfToken(token);
                if (result.ok) setToken('');
                return result;
              })}
              disabled={!token.trim()}
            >
              {t('models.saveToken')}
            </Button>
            <Button variant="ghost" onClick={() => void api.models.clearHfToken().then(() => refresh())}>
              {t('models.clearToken')}
            </Button>
          </div>
          <p className="mt-2 text-xs text-slate-400">
            {snapshot?.hfTokenConfigured ? t('models.tokenConfigured') : t('models.tokenMissing')}
          </p>
          <div className="mt-4">
            <Button variant="default" onClick={() => void run('ollama', () => api.models.startOllama())}>
              {t('models.startOllama')}
            </Button>
            <p className="mt-2 text-xs text-slate-400">{snapshot?.ollamaModelsPath || t('models.ollamaDefault')}</p>
          </div>
        </Card>
      </div>
    </div>
  );
}

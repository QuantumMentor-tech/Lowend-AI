import { useEffect, useState } from 'react';
import type { SettingsState } from '../../shared/types';
import type { SetupSnapshot } from '../../shared/setup';
import type { LookSnapshot } from '../../shared/types';
import type { ModelDoctorResult } from '../../shared/models';
import { getApi } from '../lib/bridge';
import { STYLE_GROUPS } from '../../core/look/presets';
import { t } from '../i18n';
import { Card, CardTitle, KeyValue, PageHeader } from '../components/Page';
import Button from '../components/Button';
import ModelsPage from './ModelsPage';
import DemoJobPanel from '../features/DemoJobPanel';

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / 1024 ** 2;
  return `${Math.max(1, Math.round(mb))} MB`;
}

function formatMinutes(minutes: number): string {
  if (minutes <= 0) return 'ready now';
  if (minutes < 60) return `about ${minutes} min`;
  return `about ${(minutes / 60).toFixed(1)} h`;
}

export default function SetupPage({
  state,
  focus,
  onFocusConsumed,
}: {
  state: SettingsState | null;
  focus?: string | null;
  onFocusConsumed?: () => void;
}) {
  const api = getApi();
  const [setup, setSetup] = useState<SetupSnapshot | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [doctor, setDoctor] = useState<ModelDoctorResult | null>(null);
  const [look, setLook] = useState<LookSnapshot | null>(null);
  const [styleFilter, setStyleFilter] = useState('Anime');
  const [refreshingStyles, setRefreshingStyles] = useState(false);
  const caps = state?.capabilities;
  const paths = caps?.paths;

  const refresh = async () => {
    try {
      setSetup(await api.setup.snapshot());
    } catch {
      setMessage('Could not read Setup Center status.');
    }
  };

  useEffect(() => {
    void refresh();
    void api.look
      .snapshot()
      .then(setLook)
      .catch(() => undefined);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!focus) return;
    const target = document.getElementById(`setup-${focus}`);
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    onFocusConsumed?.();
  }, [focus, onFocusConsumed]);

  const run = async (key: string, action: () => Promise<string>) => {
    setBusy(key);
    setMessage('');
    try {
      setMessage(await action());
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  const paintStyles = async () => {
    if (!look) return;
    setRefreshingStyles(true);
    setMessage('');
    let painted = 0;
    try {
      for (const preset of look.presets) {
        setMessage(`Painting ${painted + 1}/${look.presets.length}: ${preset.name}`);
        const result = await api.look.paintStyle(preset.id);
        if (result.ok && result.previewImage) {
          painted += 1;
          setLook((current) =>
            current
              ? {
                  ...current,
                  presets: current.presets.map((entry) =>
                    entry.id === preset.id ? { ...entry, previewImage: result.previewImage } : entry,
                  ),
                }
              : current,
          );
        }
      }
      setMessage(`Painted ${painted}/${look.presets.length} style previews.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setRefreshingStyles(false);
    }
  };

  const hardware = setup?.hardware;
  const mode = setup?.installMode ?? 'cloud';
  const localAvailable = Boolean(hardware?.gpu.usable);
  const classLabel: Record<string, string> = {
    cloud: 'Cloud-only',
    cpu: 'CPU tier',
    gpu4: 'GPU 4 GB',
    gpu8: 'GPU 8 GB',
    gpu16: 'GPU 16 GB+',
  };

  return (
    <div>
      <PageHeader title={t('setup.title')} lede={t('setup.lede')} />

      {message && (
        <p role="status" className="mb-4 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
          {message}
        </p>
      )}

      <div id="setup-hardware" className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>This PC</CardTitle>
              <p className="mt-2 text-sm font-medium">
                {hardware ? classLabel[hardware.class] : 'Detecting hardware…'}
              </p>
            </div>
            <Button
              variant="ghost"
              disabled={busy === 'detect'}
              onClick={() =>
                void run('detect', async () => {
                  const next = await api.setup.detect();
                  setSetup(next);
                  return 'Hardware detection updated.';
                })
              }
            >
              Detect again
            </Button>
          </div>

          {hardware && (
            <>
              <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300">{hardware.message}</p>
              <p className="mt-2 text-xs font-medium text-indigo-600 dark:text-indigo-300">
                Recommendation: {hardware.recommendation}
              </p>
              <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
                <KeyValue label="GPU" value={hardware.gpu.name ?? 'None detected'} />
                <KeyValue label="VRAM" value={hardware.gpu.vramGb !== null ? `${hardware.gpu.vramGb} GB` : '—'} />
                <KeyValue label="Driver" value={hardware.gpu.driver ?? '—'} />
                <KeyValue
                  label="CUDA"
                  value={hardware.gpu.cudaAvailable ? `available${hardware.gpu.computeCapability ? ` (compute ${hardware.gpu.computeCapability})` : ''}` : 'not available'}
                />
                <KeyValue label="CPU" value={hardware.cpu.model} />
                <KeyValue label="Cores / threads" value={`${hardware.cpu.physicalCores} / ${hardware.cpu.logicalThreads}`} />
                <KeyValue label="RAM" value={`${hardware.ramGb} GB`} />
                <KeyValue label="Free disk" value={hardware.freeDiskGb !== null ? `${hardware.freeDiskGb} GB` : '—'} />
                <KeyValue label="OS" value={hardware.os} />
              </dl>
            </>
          )}
        </Card>

        <Card>
          <CardTitle>Install mode</CardTitle>
          <div className="mt-3 grid gap-3">
            <button
              type="button"
              data-testid="setup-mode-local"
              disabled={!localAvailable || busy === 'local'}
              onClick={() =>
                void run('local', async () => {
                  setSetup(await api.setup.setMode('local'));
                  return 'Local mode selected.';
                })
              }
              className={`rounded-lg border p-3 text-left transition ${
                mode === 'local'
                  ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/10'
                  : 'border-slate-200 hover:border-indigo-300 dark:border-slate-800'
              } disabled:cursor-not-allowed disabled:opacity-50`}
            >
              <p className="text-sm font-semibold">Local</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {localAvailable
                  ? 'Runs the supported NVIDIA model set on this PC. No API keys needed for local engines.'
                  : 'Requires a supported NVIDIA GPU. Detect again after installing a driver or GPU.'}
              </p>
            </button>
            <button
              type="button"
              data-testid="setup-mode-cloud"
              disabled={busy === 'cloud'}
              onClick={() =>
                void run('cloud', async () => {
                  setSetup(await api.setup.setMode('cloud'));
                  return 'Cloud mode selected.';
                })
              }
              className={`rounded-lg border p-3 text-left transition ${
                mode === 'cloud'
                  ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/10'
                  : 'border-slate-200 hover:border-indigo-300 dark:border-slate-800'
              }`}
            >
              <p className="text-sm font-semibold">Cloud</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Small download. Uses API keys for AI, voice and images; local FFmpeg editing still works.
              </p>
            </button>
          </div>
        </Card>
      </div>

      {hardware?.limited && (
        <Card className="mt-4 border-amber-300 dark:border-amber-700">
          <CardTitle>Limited mode</CardTitle>
          <p className="mt-2 text-sm text-slate-700 dark:text-slate-200">
            Local GPU engines are unavailable on this PC. These features still work:
          </p>
          <ul className="mt-2 list-disc pl-5 text-xs leading-6 text-slate-600 dark:text-slate-300">
            {hardware.limitedWorks.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </Card>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>Automatic setup</CardTitle>
          {setup ? (
            <>
              {setup.plan.items.length === 0 ? (
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                  No additional local components match this PC.
                </p>
              ) : (
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                  {setup.plan.items.length} components fit this PC · {formatBytes(setup.plan.totalBytes)} ·{' '}
                  {formatMinutes(setup.plan.minutes)}
                </p>
              )}
              {setup.plan.items.length > 0 && (
                <ul className="mt-2 max-h-32 overflow-auto text-xs text-slate-500 dark:text-slate-400">
                  {setup.plan.items.map((item) => (
                    <li key={item.id}>
                      {item.name} · {item.sizeApprox ?? 'size unknown'}
                    </li>
                  ))}
                </ul>
              )}
              <Button
                className="mt-3"
                disabled={!setup.plan.items.length || busy === 'auto'}
                onClick={() =>
                  void run('auto', async () => {
                    const result = await api.setup.autoSetup();
                    await refresh();
                    return result.ok ? `${result.queued.length} downloads queued.` : result.error ?? 'No components queued.';
                  })
                }
              >
                Set up my PC
              </Button>
            </>
          ) : (
            <p className="mt-2 text-sm text-slate-400">Detecting recommended components…</p>
          )}
        </Card>

        <Card id="setup-doctor">
          <CardTitle>Maintenance</CardTitle>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              variant="ghost"
              disabled={busy === 'doctor'}
              onClick={() =>
                void run('doctor', async () => {
                  const result = await api.models.doctor();
                  setDoctor(result);
                  return result.ok
                    ? `Model Doctor checked ${result.checked} component sets; no damaged files.`
                    : `Model Doctor found ${result.issues.length} problem set(s).`;
                })
              }
            >
              Run Model Doctor
            </Button>
            <Button
              variant="ghost"
              disabled={busy === 'repair'}
              onClick={() =>
                void run('repair', async () => {
                  const result = await api.setup.repair();
                  await refresh();
                  return result.ok
                    ? `Repair checked ${result.checked} sets and restarted engines.`
                    : `Repair checked ${result.checked} sets; ${result.missing} need attention.`;
                })
              }
            >
              Repair
            </Button>
            <Button
              variant="ghost"
              disabled={busy === 'report'}
              onClick={() =>
                void run('report', async () => {
                  const result = await api.setup.createReport();
                  return result.ok ? `Error report created: ${result.path}` : result.error ?? 'Report failed.';
                })
              }
            >
              Create error report
            </Button>
            <Button
              variant="ghost"
              disabled={busy === 'output'}
              onClick={() =>
                void run('output', async () => {
                  const result = await api.settings.chooseOutputDir();
                  return result.canceled ? 'Output folder unchanged.' : `Output folder set to ${result.outputDir}.`;
                })
              }
            >
              Output folder
            </Button>
          </div>
          {doctor && !doctor.ok && (
            <div className="mt-3 rounded-lg border border-rose-200 p-3 text-xs dark:border-rose-900">
              <p className="font-medium text-rose-700 dark:text-rose-300">Damaged or missing files</p>
              <ul className="mt-1 list-disc pl-4">
                {doctor.issues.map((issue) => (
                  <li key={issue.itemId}>
                    {issue.itemName}: {issue.files.join(', ')}
                  </li>
                ))}
              </ul>
              <Button
                className="mt-2"
                variant="ghost"
                onClick={() =>
                  void run('redownload', async () => {
                    for (const issue of doctor.issues) await api.models.download(issue.itemId);
                    await refresh();
                    return 'Damaged components queued for re-download.';
                  })
                }
              >
                Quarantine and re-download damaged files
              </Button>
            </div>
          )}
        </Card>
      </div>

      <div id="setup-styles" className="mt-6">
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>Style previews</CardTitle>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                36 original styles in seven groups. Paint one example per style with the best available image provider.
              </p>
            </div>
            <Button variant="primary" disabled={refreshingStyles || !look} onClick={() => void paintStyles()}>
              {refreshingStyles ? 'Painting…' : look?.presets.some((preset) => preset.previewImage) ? 'Paint again' : 'Paint'}
            </Button>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {STYLE_GROUPS.map((group) => (
              <button
                key={group}
                type="button"
                data-testid={`style-filter-${group}`}
                onClick={() => setStyleFilter(group)}
                className={`rounded-full border px-2.5 py-1 text-[11px] ${
                  styleFilter === group
                    ? 'border-indigo-400 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-200'
                    : 'border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400'
                }`}
              >
                {group}
              </button>
            ))}
          </div>
          {styleFilter === 'My styles' ? (
            look && look.styles.length > 0 ? (
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {look.styles.map((style) => (
                  <div key={style.id} className="rounded-lg border border-slate-200 p-2 dark:border-slate-800">
                    <p className="text-xs font-semibold">{style.name}</p>
                    <p className="text-[11px] text-slate-400">{style.description || 'Custom style'}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
                No saved styles yet. Create one in the Look tab.
              </p>
            )
          ) : (
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {(look?.presets ?? [])
                .filter((preset) => preset.group === styleFilter)
                .map((preset) => (
                  <div
                    key={preset.id}
                    data-testid={`style-preview-${preset.id}`}
                    className="rounded-lg border border-slate-200 p-2 dark:border-slate-800"
                  >
                    <div className="aspect-video overflow-hidden rounded bg-slate-100 dark:bg-slate-800">
                      {preset.previewImage ? (
                        <img src={preset.previewImage} alt={preset.name} className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full items-center justify-center text-[11px] text-slate-400">
                          Not painted
                        </div>
                      )}
                    </div>
                    <p className="mt-1 text-xs font-semibold">{preset.name}</p>
                    <p className="text-[11px] text-slate-400">{preset.colourGradeHint}</p>
                  </div>
                ))}
            </div>
          )}
        </Card>
      </div>

      <div id="setup-components" className="mt-6">
        <ModelsPage embedded />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>Data layout</CardTitle>
          <dl className="mt-2 grid grid-cols-1 gap-x-6 lg:grid-cols-2">
            <KeyValue label={t('setup.dataRoot')} value={paths?.dataRoot ?? '—'} mono />
            <KeyValue label={t('setup.appRoot')} value={paths?.appRoot ?? '—'} mono />
            <KeyValue label={t('setup.modelsDir')} value={paths?.modelsDir ?? '—'} mono />
            <KeyValue label={t('setup.enginesDir')} value={paths?.enginesDir ?? '—'} mono />
            <KeyValue label={t('setup.logsDir')} value={paths?.logsDir ?? '—'} mono />
            <KeyValue label={t('setup.outputDir')} value={state?.settings.outputDir ?? '—'} mono />
          </dl>
        </Card>
        <Card>
          <CardTitle>{t('setup.versions')}</CardTitle>
          <dl className="mt-2 grid grid-cols-2 gap-x-6">
            <KeyValue label="App" value={caps?.versions.app ?? '—'} />
            <KeyValue label="Electron" value={caps?.versions.electron ?? '—'} />
            <KeyValue label="Node" value={caps?.versions.node ?? '—'} />
            <KeyValue label="Platform" value={caps?.platform ?? '—'} />
          </dl>
        </Card>
      </div>

      <div id="setup-engines" className="mt-6">
        <DemoJobPanel />
      </div>
    </div>
  );
}

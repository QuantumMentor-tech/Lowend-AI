import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ModelGroup, ModelItem, ModelProgress, ModelsSnapshot } from '../../shared/models';
import type { FolderScanResult } from '../../shared/model-scanner';
import { tierReason, tierSupported } from '../../core/models/catalog';
import { getApi } from '../lib/bridge';
import { t } from '../i18n';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/Page';
import {
  Badge,
  Banner,
  Button,
  Card,
  Dialog,
  Drawer,
  EmptyState,
  IconButton,
  Menu,
  ProgressBar,
  SearchInput,
  SegmentedControl,
  Skeleton,
  Tooltip,
} from '../design-system';

const GROUPS: { id: ModelGroup; label: string }[] = [
  { id: 'core', label: 'Core tools' },
  { id: 'captions', label: 'Captions' },
  { id: 'voice', label: 'Voices' },
  { id: 'ai_text', label: 'AI text' },

  { id: 'images', label: 'Images' },
  { id: 'video', label: 'Video' },
  { id: 'music', label: 'Music' },
];

type Filter = 'all' | 'recommended' | 'installed' | 'missing';

function formatSize(bytes: number | null | undefined, fallback?: string | null): string {
  if (bytes === null || bytes === undefined) return fallback && /GB|MB/i.test(fallback) ? normalizeSize(fallback) : 'Size shown before download';
  if (bytes <= 0) return '0 B';
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1).replace(/\.0$/, '')} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  if (bytes >= 1e3) return `${Math.round(bytes / 1e3)} KB`;
  return `${bytes} B`;
}

function normalizeSize(value: string): string {
  return value.replace(/MiB/i, 'MB').replace(/GiB/i, 'GB');
}

function speed(value: number | null): string {
  if (!value) return '—';
  return value >= 1e6 ? `${(value / 1e6).toFixed(1)} MB/s` : `${Math.round(value / 1e3)} KB/s`;
}

function eta(value: number | null): string {
  if (value === null || value === undefined) return '—';
  if (value < 60) return `${Math.round(value)}s left`;
  return `${Math.ceil(value / 60)} min left`;
}

function stateOf(progress: ModelProgress | undefined, installed: boolean) {
  if (progress?.status === 'downloading' || progress?.status === 'checking' || progress?.status === 'verifying') return 'downloading';
  if (progress?.status === 'queued') return 'queued';
  if (progress?.status === 'paused') return 'paused';
  if (progress?.status === 'failed') return 'failed';
  if (progress?.warning) return 'attention';
  if (installed || progress?.status === 'installed') return 'installed';
  return 'missing';
}

export default function ModelsPage({ embedded = false }: { embedded?: boolean }) {
  const api = getApi();
  const [snapshot, setSnapshot] = useState<ModelsSnapshot | null>(null);
  const [progress, setProgress] = useState<ModelProgress[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [group, setGroup] = useState<ModelGroup | 'all'>('all');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [realSizes, setRealSizes] = useState<Record<string, number>>({});
  const [scanResult, setScanResult] = useState<FolderScanResult | null>(null);
  const [scanning, setScanning] = useState(false);

  const chooseAndScanExternal = async () => {
    setScanning(true);
    try {
      const res = await api.models.chooseScanFolder();
      if (!res.canceled && res.result) {
        setScanResult(res.result);
        setMessage(`Scanned ${res.result.entries.length} model(s) in ${res.path ?? ''}.`);
      }
    } finally {
      setScanning(false);
    }
  };

  const rescanExternal = async () => {
    setScanning(true);
    try {
      const res = await api.models.scanFolder(scanResult?.folder);
      if (res) {
        setScanResult(res);
        setMessage(`Rescanned ${res.entries.length} model(s).`);
      }
    } finally {
      setScanning(false);
    }
  };

  const confirmScanned = async (entryId: string, confirmed: boolean) => {
    const res = await api.models.confirmScannedModel({ entryId, confirmed });
    if (res) setScanResult(res);
  };
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [pending, setPending] = useState<{ item?: ModelItem; group?: ModelGroup } | null>(null);
  const [pendingFolder, setPendingFolder] = useState('');
  const [technicalOpen, setTechnicalOpen] = useState(false);
  const [dockOpen, setDockOpen] = useState(false);
  const [offline, setOffline] = useState(!navigator.onLine);

  const refresh = useCallback(async () => {
    try {
      const next = await api.models.snapshot();
      setSnapshot(next);
      setProgress(next.progress);
    } catch {
      setMessage('Could not read the model catalog. Retry when the app is online.');
    }
  }, [api]);

  useEffect(() => {
    void refresh();
    const offProgress = api.models.onProgress((next) => {
      setProgress(next);
      setProgress((current) => {
        const totals: Record<string, number> = {};
        for (const entry of current) if (entry.total > 0) totals[entry.id] = entry.total;
        if (Object.keys(totals).length) setRealSizes((sizes) => ({ ...sizes, ...totals }));
        return current;
      });
    });
    const offCatalog = api.models.onCatalogChanged((next) => {
      setSnapshot(next);
      setProgress(next.progress);
    });
    const online = () => setOffline(false);
    const gone = () => setOffline(true);
    window.addEventListener('online', online);
    window.addEventListener('offline', gone);
    return () => {
      offProgress();
      offCatalog();
      window.removeEventListener('online', online);
      window.removeEventListener('offline', gone);
    };
  }, [api, refresh]);

  const active = useMemo(() => new Map(progress.map((entry) => [entry.id, entry])), [progress]);
  const installed = useMemo(() => new Set(snapshot?.installed ?? []), [snapshot]);
  const tier = snapshot?.hardwareTier ?? 'cpu';
  const items = useMemo(() => snapshot?.catalog.items ?? [], [snapshot]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return items.filter((item) => {
      const inGroup =
        group === 'all' || item.group === group || (group === 'core' && item.group === 'image_video_engine');
      if (!inGroup) return false;
      const isInstalled = installed.has(item.id);
      const isRecommended = !isInstalled && tierSupported(item.tier, tier, 64);
      if (filter === 'recommended' && !isRecommended) return false;
      if (filter === 'installed' && !isInstalled) return false;
      if (filter === 'missing' && isInstalled) return false;
      if (!needle) return true;
      return `${item.name} ${item.description ?? ''} ${item.licenceShort ?? ''}`.toLowerCase().includes(needle);
    });
  }, [items, group, installed, tier, filter, query]);
  const recommended = items.filter((item) => !installed.has(item.id) && tierSupported(item.tier, tier, 64));
  const installedBytes = items.filter((item) => installed.has(item.id)).reduce((sum, item) => sum + (item.sizeBytesApprox ?? 0), 0);
  const recommendedBytes = recommended.reduce((sum, item) => sum + (item.sizeBytesApprox ?? 0), 0);
  const currentFolder = snapshot?.folders[group === 'all' ? 'all' : group] ?? snapshot?.folders.all ?? '';
  const details = detailsId ? items.find((item) => item.id === detailsId) : null;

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

  const startDownload = async (item: ModelItem) => {
    const remembered = snapshot?.folders[item.group] ?? snapshot?.folders.all;
    if (!remembered) {
      setPending({ item });
      setPendingFolder(snapshot?.folders.all ?? '');
      return;
    }
    await queueItem(item);
    setMessage(`Download queued. Change the folder from the row menu.`);
  };

  const queueItem = async (item: ModelItem) => {
    setBusy(item.id);
    const result = await api.models.download(item.id);
    if (result.ok) {
      setProgress((current) =>
        current.some((entry) => entry.id === item.id)
          ? current
          : [
              ...current,
              {
                id: item.id,
                status: 'queued',
                files: [],
                bytes: 0,
                total: 0,
                percent: 0,
                speedBps: null,
                etaSec: null,
              },
            ],
      );
      setMessage('Download queued.');
      setDockOpen(true);
    } else setMessage(result.error ?? t('models.failed'));
    setBusy('');
  };

  const startGroup = async (groupId: ModelGroup) => {
    const remembered = snapshot?.folders[groupId] ?? snapshot?.folders.all;
    if (!remembered) {
      setPending({ group: groupId });
      setPendingFolder(snapshot?.folders.all ?? '');
      return;
    }
    const result = await api.models.downloadGroup(groupId);
    setMessage(result.ok ? `${result.queued.length} downloads queued.` : result.error ?? t('models.failed'));
    await refresh();
  };

  const chooseFolder = async (groupId: ModelGroup | 'all') => {
    const result = await api.models.chooseFolder(groupId);
    if (!result.canceled && result.path) {
      setPendingFolder(result.path);
      await refresh();
    }
  };

  const confirmStart = async () => {
    if (!pending) return;
    const groupId = pending.item?.group ?? pending.group;
    const folder = pendingFolder || snapshot?.defaultModelsFolder;
    if (groupId && folder) {
      const saved = await api.models.setFolder(groupId, folder);
      if (!saved.ok) {
        setMessage(saved.error ?? 'Could not set the model folder.');
        return;
      }
    }
    if (pending.item) await queueItem(pending.item);
    else if (pending.group) await startGroup(pending.group);
    setPending(null);
  };

  const checkLink = async (item: ModelItem) => {
    const url = item.files[0]?.url;
    if (!url) return;
    const result = await api.models.checkUrl(url);
    if (result.ok && result.contentLength) {
      setRealSizes((sizes) => ({ ...sizes, [item.id]: result.contentLength as number }));
      setMessage('Link is available.');
    } else setMessage(result.message ?? 'That link is unavailable.');
  };

  const activeDownloads = progress.filter((entry) => ['downloading', 'queued', 'checking', 'verifying', 'paused'].includes(entry.status));
  const totalBytes = activeDownloads.reduce((sum, entry) => sum + entry.total, 0);
  const doneBytes = activeDownloads.reduce((sum, entry) => sum + entry.bytes, 0);
  const totalSpeed = activeDownloads.reduce((sum, entry) => sum + (entry.speedBps ?? 0), 0);
  const totalEta = activeDownloads.length ? Math.max(...activeDownloads.map((entry) => entry.etaSec ?? 0)) : null;

  const actionMenu = (item: ModelItem) => (
    <Menu
      label={`More actions for ${item.name}`}
      items={[
        { id: 'choose', label: 'Choose folder', icon: 'folder', onSelect: () => void chooseFolder(item.group) },
        { id: 'details', label: 'Details', icon: 'info', onSelect: () => setDetailsId(item.id) },
        { id: 'check', label: 'Check link', icon: 'refresh', onSelect: () => void checkLink(item) },
        { id: 'verify', label: 'Re-verify files', icon: 'check', onSelect: () => void run(item.id, () => api.models.doctor()) },
        { id: 'report', label: 'Report broken link', icon: 'warning', danger: true, onSelect: () => void report(item) },
        ...(installed.has(item.id)
          ? [
              { id: 'open', label: 'Open folder', icon: 'folder' as const, onSelect: () => void api.models.openFolder(item.id) },
              { id: 'remove', label: 'Remove', icon: 'close' as const, danger: true, onSelect: () => void run(item.id, () => api.models.remove(item.id)) },
            ]
          : []),
      ]}
    />
  );

  const report = async (item: ModelItem) => {
    const url = item.files[0]?.url;
    if (!url) return;
    await api.models.reportBrokenLink(item.id, url);
    setMessage('Broken link copied to the clipboard.');
  };

  const row = (item: ModelItem) => {
    const state = stateOf(active.get(item.id), installed.has(item.id));
    const progressEntry = active.get(item.id);
    const reason = tierReason(item.tier, tier, 64);
    const size = realSizes[item.id] ?? progressEntry?.total ?? item.sizeBytesApprox;
    const sizeText = formatSize(size, item.sizeApprox);
    const requirement = item.requirements?.find((entry) => entry.itemId);
    const disabled = Boolean(reason) || busy === item.id;
    return (
      <Card key={item.id} data-testid={`model-${item.id}`} className={`grid gap-4 p-4 ${reason ? 'opacity-60' : ''} min-[900px]:grid-cols-[minmax(0,1fr)_10.5rem]`}>
        <div className="flex min-w-0 gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-surface-raised text-text-muted">
            <Icon name="models" />
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-section" data-testid={`model-name-${item.id}`}>{item.name}</h3>
            <p className="mt-0.5 line-clamp-2 text-caption text-text-muted">{item.description ?? item.notes ?? ''}</p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <Badge icon="dot">{sizeText}</Badge>
              <Badge tone={item.tier === 'cpu' ? 'neutral' : 'tier'} icon="pro">{item.tier === 'cpu' ? 'Runs on CPU' : `${item.tier.slice(3)} GB GPU`}</Badge>
              <Badge icon="check">{item.licenceShort ?? 'See source page'}</Badge>
              {item.badge && <Badge tone={item.badgeTone ?? 'neutral'} icon="info">{item.badge}</Badge>}
              {state === 'installed' && <Badge tone="success" icon="check">Installed</Badge>}
              {state === 'failed' && <Badge tone="danger" icon="warning">Download failed</Badge>}
              {state === 'attention' && <Badge tone="warning" icon="warning">Needs attention</Badge>}
              {reason && <Badge tone="warning" icon="warning">{reason}</Badge>}
              {requirement && <Badge tone="info" icon="warning">{requirement.label}</Badge>}
            </div>
          </div>
        </div>
        <div className="min-[900px]:w-42" data-testid={`model-action-${item.id}`}>
          {state === 'downloading' && progressEntry ? (
            <div aria-live="polite">
              <ProgressBar value={progressEntry.percent} label="Downloading" />
              <p className="mt-1 text-caption text-text-muted">{progressEntry.percent}% · {speed(progressEntry.speedBps)} · {eta(progressEntry.etaSec)}</p>
              <div className="mt-2 flex gap-1">
                <IconButton label="Pause" icon="pause" size="sm" onClick={() => void api.models.pause(item.id)} />
                <IconButton label="Cancel" icon="close" size="sm" onClick={() => void api.models.cancel(item.id)} />
              </div>
            </div>
          ) : state === 'queued' ? (
            <div className="flex items-center gap-2"><Badge tone="info" icon="clock">Queued</Badge><Button variant="ghost" size="sm" onClick={() => void api.models.cancel(item.id)}>Cancel</Button></div>
          ) : state === 'paused' ? (
            <Button variant="primary" onClick={() => void api.models.resume(item.id)} icon={<Icon name="play" />}>Resume</Button>
          ) : state === 'failed' ? (
            <div>
              <Badge tone="danger" icon="warning">{progressEntry?.error ?? 'Download failed'}</Badge>
              <div className="mt-1 flex gap-1">
                <Button variant="secondary" size="sm" onClick={() => void queueItem(item)}>Retry</Button>
                <Button variant="ghost" size="sm" onClick={() => void report(item)}>Report broken link</Button>
              </div>
            </div>
          ) : state === 'attention' ? (
            <div><Badge tone="warning" icon="warning">Needs attention</Badge><Button className="mt-1" variant="secondary" onClick={() => void run(item.id, () => api.models.doctor())}>Fix</Button></div>
          ) : state === 'installed' ? (
            <div className="flex items-center justify-between gap-2"><Badge tone="success" icon="check">Installed</Badge>{actionMenu(item)}</div>
          ) : reason ? (
            <Tooltip label={reason}><span><Button variant="primary" disabled icon={<Icon name="download" />}>Download</Button></span></Tooltip>
          ) : requirement ? (
            <Button variant="secondary" disabled={!requirement.itemId} onClick={() => { const req = items.find((entry) => entry.id === requirement.itemId); if (req) void startDownload(req); }}>
              Install requirement first
            </Button>
          ) : (
            <div className="flex items-center gap-1">
              <Button variant="primary" data-testid={`model-download-${item.id}`} disabled={disabled} onClick={() => void startDownload(item)} icon={<Icon name="download" />}>Download</Button>
              {actionMenu(item)}
            </div>
          )}
        </div>
      </Card>
    );
  };

  const statusBlock = !snapshot ? (
    <Card><Skeleton lines={5} /></Card>
  ) : filtered.length === 0 ? (
    <EmptyState title="No models match" body="Clear the search or filters to see everything." action={<Button variant="secondary" onClick={() => { setQuery(''); setFilter('all'); setGroup('all'); }}>Clear filters</Button>} />
  ) : null;

  return (
    <div className="pb-24">
      {!embedded && <PageHeader title="Models and tools" lede="Download the local models and tools your PC can use. Cloud accounts cover the rest." />}

      {offline && <Banner tone="warning" title="You are offline" action={<Button variant="secondary" onClick={() => void refresh()}>Retry</Button>}>Local tools still work; downloads and cloud accounts need a connection.</Banner>}

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface p-4">
        <div>
          <h2 className="text-section font-semibold">Local model library</h2>
          <p className="mt-1 text-caption text-text-muted">Installed {formatSize(installedBytes)} · Recommended for your PC {formatSize(recommendedBytes)}</p>
          <p className="mt-1 break-all text-caption text-text-muted">Models folder: {currentFolder || 'Not chosen yet'}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={() => void chooseFolder(group)}>Change folder</Button>
          <Button variant="primary" onClick={() => void api.models.downloadRecommended().then((r) => setMessage(r.ok ? `${r.queued.length} downloads queued.` : r.error ?? t('models.failed')))}>Download recommended</Button>
        </div>
      </div>

      <Banner tone={tier === 'cpu' ? 'info' : 'success'} title={`Your PC: ${tier === 'cpu' ? 'CPU tier' : `${tier.slice(3)} GB GPU`}`}>
        {tier === 'cpu' ? 'Your PC can run voices, captions and editing. Pictures and video need cloud accounts or a supported NVIDIA GPU.' : 'Your PC can run the recommended local picture and video models as well as voices, captions and editing.'}
      </Banner>

      <Card className="mt-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-section font-semibold">Scan an existing model folder</h2>
            <p className="text-caption text-text-muted">
              Scans .safetensors, .gguf, diffusers, .onnx and ComfyUI checkpoints by file header
              without loading weights into memory.
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" disabled={scanning} onClick={() => void chooseAndScanExternal()}>
              {scanning ? 'Scanning…' : 'Scan external folder'}
            </Button>
            {scanResult && (
              <Button variant="ghost" disabled={scanning} onClick={() => void rescanExternal()}>
                Rescan
              </Button>
            )}
          </div>
        </div>

        {scanResult && (
          <div className="mt-3 space-y-2 text-xs">
            <div className="text-text-muted">
              Folder: <code>{scanResult.folder}</code> · {scanResult.entries.length} item(s) ·{' '}
              {scanResult.unsupportedCount} unsupported · {scanResult.corruptCount} corrupt/truncated
            </div>
            {scanResult.entries.map((entry) => (
              <div
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 p-2.5"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 font-medium">
                    <span>{entry.fileName}</span>
                    <Badge tone={entry.capability === 'Unsupported' ? 'warning' : 'success'}>
                      {entry.capability}
                    </Badge>
                    <Badge tone={entry.integrity === 'valid' ? 'success' : 'danger'}>
                      {entry.integrity}
                    </Badge>
                    <span className="text-[11px] text-text-muted">
                      {entry.detectedFormat} · confidence: {entry.confidence}
                      {entry.backend ? ` · ${entry.backend}` : ''}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-text-muted">{entry.diagnostic}</div>
                </div>
                {entry.integrity === 'valid' && entry.capability !== 'Unsupported' && (
                  <Button
                    size="sm"
                    variant={entry.confirmed ? 'primary' : 'secondary'}
                    onClick={() => void confirmScanned(entry.id, !entry.confirmed)}
                  >
                    {entry.confirmed ? 'Confirmed' : 'Confirm & Add'}
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="mt-3 space-y-3">
        <SearchInput value={query} onChange={setQuery} placeholder="Search models and tools" />
        <SegmentedControl label="Model filter" value={filter} onChange={(value) => setFilter(value as Filter)} options={[
          { value: 'all', label: 'All' }, { value: 'recommended', label: 'Recommended' }, { value: 'installed', label: 'Installed' }, { value: 'missing', label: 'Not installed' },
        ]} />
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant={group === 'all' ? 'primary' : 'ghost'} onClick={() => setGroup('all')}>All groups</Button>
          {GROUPS.map((entry) => <Button key={entry.id} size="sm" variant={group === entry.id ? 'primary' : 'ghost'} onClick={() => setGroup(entry.id)}>{entry.label}</Button>)}
        </div>
      </div>

      {recommended.length > 0 && (
        <section className="mt-6">
          <div className="mb-2 flex items-center justify-between"><h2 className="text-section">Recommended for your PC</h2><Button variant="secondary" onClick={() => void api.models.downloadRecommended()}>Download recommended</Button></div>
          <div className="space-y-3">{recommended.map(row)}</div>
        </section>
      )}

      <div className="mt-6 space-y-3">
        {GROUPS.filter((entry, index, all) => all.findIndex((other) => other.label === entry.label) === index).map((entry) => {
          const groupItems = filtered.filter((item) => (item.group === entry.id || (entry.id === 'core' && item.group === 'image_video_engine')) && !recommended.some((rec) => rec.id === item.id));
          if (!groupItems.length) return null;
          const open = expanded[entry.id] ?? true;
          return (
            <div key={entry.id} className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface p-3">
                <button type="button" className="flex items-center gap-2 text-left text-section" onClick={() => setExpanded((current) => ({ ...current, [entry.id]: !open }))}>
                  <Icon name={open ? 'chevron-down' : 'chevron-right'} />{entry.label}
                  <span className="text-caption text-text-muted">{groupItems.length} items · {formatSize(groupItems.reduce((sum, item) => sum + (item.sizeBytesApprox ?? 0), 0))}</span>
                </button>
                <Button variant="secondary" size="sm" onClick={() => void startGroup(entry.id)}>Download group</Button>
              </div>
              {open && groupItems.map(row)}
            </div>
          );
        })}
      </div>

      <div className="mt-6">{statusBlock}</div>

      {activeDownloads.length > 0 && (
        <div className="sticky bottom-3 z-30 mt-6 rounded-xl border border-border bg-surface-raised p-3 shadow-overlay" data-testid="models-download-dock" aria-live="polite">
          <button type="button" className="flex w-full items-center justify-between gap-2 text-left" onClick={() => setDockOpen((value) => !value)}>
            <span className="flex items-center gap-2"><Icon name="download" /> {activeDownloads.length} download{activeDownloads.length === 1 ? '' : 's'}</span>
            <span className="text-caption text-text-muted">{formatSize(doneBytes)} / {formatSize(totalBytes)} · {speed(totalSpeed)} · {eta(totalEta)}</span>
          </button>
          <div className="mt-2"><ProgressBar value={totalBytes ? (doneBytes / totalBytes) * 100 : null} /></div>
          <div className="mt-2 flex gap-2"><Button variant="ghost" size="sm" onClick={() => activeDownloads.forEach((entry) => void api.models.pause(entry.id))}>Pause all</Button><Button variant="ghost" size="sm" onClick={() => activeDownloads.forEach((entry) => void api.models.cancel(entry.id))}>Cancel all</Button></div>
          {dockOpen && <ul className="mt-2 space-y-1 text-caption text-text-muted">{activeDownloads.map((entry) => <li key={entry.id}>{entry.id} · {entry.percent}%</li>)}</ul>}
        </div>
      )}

      <Dialog open={Boolean(pending)} onClose={() => setPending(null)} title="Save to" footer={<><Button variant="ghost" onClick={() => setPending(null)}>Cancel</Button><Button variant="primary" onClick={() => void confirmStart()}>Start download</Button></>}>
        <p className="text-caption">Default folder</p>
        <p className="mt-1 break-all rounded-md bg-surface px-2 py-1 font-mono text-caption">{pendingFolder || 'Choose a folder'}</p>
        <p className="mt-2 text-caption">Free space: {formatSize(snapshot?.freeSpaceBytes)}</p>
        <div className="mt-2 flex items-center justify-between"><label className="flex items-center gap-2 text-caption"><input type="checkbox" defaultChecked /> Remember for this group</label><Button variant="secondary" size="sm" onClick={() => void chooseFolder(pending?.item?.group ?? pending?.group ?? 'all')}>Change</Button></div>
      </Dialog>

      <Drawer open={Boolean(details)} onClose={() => { setDetailsId(null); setTechnicalOpen(false); }} title={details?.name ?? 'Details'} side="right">
        {details && (
          <div className="space-y-3 text-caption">
            <p>{details.description}</p>
            <p><strong>Licence:</strong> {details.licenceShort ?? details.license ?? 'See source page'}</p>
            <div><strong>Files</strong><ul className="mt-1 space-y-1">{details.files.map((file) => <li key={file.filename}>{file.filename}</li>)}</ul></div>
            {details.requirements?.length ? <p><strong>Requirements:</strong> {details.requirements.map((entry) => entry.label).join(', ')}</p> : null}
            {details.source && <p className="break-all"><strong>Source:</strong> {details.source}</p>}
            <div className="flex flex-wrap gap-2"><Button variant="secondary" size="sm" onClick={() => void checkLink(details)}>Check link</Button><Button variant="ghost" size="sm" onClick={() => void report(details)}>Report broken link</Button></div>
            <details open={technicalOpen} onToggle={(event) => setTechnicalOpen((event.target as HTMLDetailsElement).open)}>
              <summary className="cursor-pointer font-medium">Technical notes</summary>
              <p className="mt-1 whitespace-pre-wrap text-text-muted">{details.devNotes || 'No technical notes.'}</p>
            </details>
          </div>
        )}
      </Drawer>

      {message && <Banner tone="info" title={message} />}
    </div>
  );
}

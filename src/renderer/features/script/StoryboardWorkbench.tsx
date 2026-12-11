import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Pacing, VisualAssetInfo, VisualControls, VisualSettings, VisualSource, VisualsSnapshot } from '../../../shared/visuals';
import type { SceneShot, ShotsSnapshot, ShotValues } from '../../../shared/shots';
import { SHOT_ANGLES, SHOT_LENSES, SHOT_LIGHTS, SHOT_MOTIONS, SHOT_SIZES } from '../../../shared/shots';
import { SHOT_PRESETS } from '../../../core/shots/presets';
import PromptTagLinter from '../../components/PromptTagLinter';
import { copyPromptText } from '../../../core/visuals/prompt';
import { formatUsd } from '../../../core/providers/pricing';
import {
  deleteScene,
  mergeScenes,
  splitScene,
  updateScene,
  type EntityContext,
  type Scene,
} from '../../../core/script';
import { getApi } from '../../lib/bridge';
import {
  Badge,
  Banner,
  Button,
  Card,
  Menu,
  SearchInput,
  SegmentedControl,
} from '../../design-system';
import { Icon } from '../../components/Icon';
import type { ScriptWorkspace } from './useScriptWorkspace';
import type { PageId } from '../../lib/pages';

const PACINGS: Pacing[] = ['fast', 'normal', 'calm'];
const SOURCES: VisualSource[] = ['auto', 'stock', 'ai'];
const FIELD = 'mt-1 w-full rounded-lg border border-border bg-surface px-2 py-1 text-caption text-text';

function fileUrl(path: string): string {
  if (/^[a-z]+:\/\//i.test(path)) return path;
  return `file:///${path.replace(/\\/g, '/')}`;
}

function pictureCountFor(scenes: number, pacing: Pacing): number {
  return Math.ceil(scenes / (pacing === 'fast' ? 1 : pacing === 'normal' ? 2 : 3));
}

function formatTime(sec: number): string {
  return `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;
}

function sceneInputs(project: ScriptWorkspace['project']) {
  const castNames = new Map(project.cast.map((entity) => [entity.id, entity.name]));
  const placeNames = new Map(project.places.map((entity) => [entity.id, entity.name]));
  return project.scenes.map((scene) => ({
    idx: scene.idx,
    chapter: scene.chapter,
    narration: scene.narration,
    imgPrompt: scene.imgPrompt,
    characterNames: scene.characterIds.map((id) => castNames.get(id)).filter((name): name is string => Boolean(name)),
    placeName: scene.placeId ? (placeNames.get(scene.placeId) ?? null) : null,
    dialogue: scene.dialogue.map((line) => ({ speaker: line.speaker, text: line.text })),
  }));
}

export default function StoryboardWorkbench({
  workspace,
  onNavigate,
  focusScene,
}: {
  workspace: ScriptWorkspace;
  onNavigate?(page: PageId): void;
  focusScene?: number | null;
}) {
  const api = getApi();
  const { project, setScenes } = workspace;
  const scenes = project.scenes;
  const [settings, setSettings] = useState<VisualSettings>({ pacing: 'normal', source: 'auto', aspect: '16:9', mood: '' });
  const [snapshot, setSnapshot] = useState<VisualsSnapshot | null>(null);
  const [assets, setAssets] = useState<VisualAssetInfo[]>([]);
  const [shots, setShots] = useState<ShotsSnapshot | null>(null);
  const [selectedIdx, setSelectedIdx] = useState(scenes[0]?.idx ?? 0);

  // A stage can ask the board to open on a specific scene (e.g. a Build square).
  useEffect(() => {
    if (focusScene !== null && focusScene !== undefined && scenes.some((scene) => scene.idx === focusScene)) {
      setSelectedIdx(focusScene);
    }
  }, [focusScene, scenes]);

  const [multi, setMulti] = useState<Set<number>>(new Set());
  const [lockedScenes, setLockedScenes] = useState<Set<number>>(new Set());
  const [playing, setPlaying] = useState(false);
  const [playSec, setPlaySec] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'info' | 'warning' | 'danger' | 'success'; text: string } | null>(null);
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [animateSeconds, setAnimateSeconds] = useState(0);
  const [variantSource, setVariantSource] = useState<Record<number, VisualSource>>({});
  const [width, setWidth] = useState(1280);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(600);
  const scrollRef = useRef<HTMLDivElement>(null);
  const total = scenes.reduce((sum, scene) => sum + scene.estDurationSec, 0);
  const ctx = useMemo<EntityContext>(() => ({ cast: project.cast, places: project.places }), [project.cast, project.places]);
  const selected = scenes.find((scene) => scene.idx === selectedIdx) ?? scenes[0] ?? null;

  useEffect(() => {
    const resize = () => {
      setWidth(scrollRef.current?.clientWidth ?? window.innerWidth);
      setViewportHeight(scrollRef.current?.clientHeight ?? 600);
    };
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      setPlaySec((value) => (value >= total ? (setPlaying(false), 0) : value + 0.1));
    }, 100);
    return () => clearInterval(timer);
  }, [playing, total]);

  const inputs = useMemo(() => sceneInputs(project), [project]);
  const controls: VisualControls = { projectId: workspace.projectId, scenes: inputs, settings };

  const load = useCallback(async () => {
    try {
      const [next, nextAssets, nextShots] = await Promise.all([
        api.visuals.plan(controls),
        api.visuals.assets(workspace.projectId),
        api.shots.snapshot(workspace.projectId),
      ]);
      setSnapshot(next);
      setAssets(nextAssets);
      setShots(nextShots);
    } catch {
      /* keep previous */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, workspace.projectId, JSON.stringify([inputs, settings])]);

  useEffect(() => {
    void load();
  }, [load]);

  const assetFor = (sceneIdx: number): VisualAssetInfo | undefined => {
    const map = snapshot?.plan.sceneMap[sceneIdx];
    return map ? assets.find((asset) => asset.groupIndex === map.group) : undefined;
  };
  const shotFor = (sceneIdx: number): SceneShot | undefined => shots?.shots.find((shot) => shot.sceneIdx === sceneIdx);

  const run = async (label: string, action: () => Promise<{ ok: boolean; error?: string | { message: string } }>) => {
    setBusy(label);
    try {
      const result = await action();
      if (!result.ok) {
        setMessage({ tone: 'danger', text: typeof result.error === 'string' ? result.error : (result.error?.message ?? 'That action failed.') });
      }
      await load();
    } catch (error) {
      setMessage({ tone: 'danger', text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(null);
    }
  };

  const updateSelected = (patch: Partial<Scene>) => {
    if (!selected) return;
    setScenes(updateScene(scenes, scenes.indexOf(selected), patch, ctx));
  };

  const select = (idx: number, additive = false) => {
    setSelectedIdx(idx);
    setMulti((current) => {
      if (!additive) return new Set([idx]);
      const next = new Set(current);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const filtered = scenes.filter((scene) => {
    const asset = assetFor(scene.idx);
    if (filter === 'empty' && asset) return false;
    if (filter === 'ready' && !asset) return false;
    if (!query.trim()) return true;
    const needle = query.toLowerCase();
    return `${scene.chapter} ${scene.narration} ${scene.imgPrompt}`.toLowerCase().includes(needle);
  });
  const columns = width >= 1280 ? 4 : width >= 960 ? 3 : width >= 640 ? 2 : 1;
  const rowHeight = 236;
  const rows = Math.ceil(filtered.length / columns);
  const startRow = Math.max(0, Math.floor(scrollTop / rowHeight) - 1);
  const endRow = Math.min(rows, startRow + Math.ceil(viewportHeight / rowHeight) + 2);
  const visible = filtered.slice(startRow * columns, endRow * columns);
  const estimate = snapshot?.estimate;
  const noProvider = snapshot ? !snapshot.stockReady && !snapshot.aiReady : false;

  if (scenes.length === 0) {
    return (
      <Card>
        <p className="text-body text-text-muted">No scenes yet. Write a script first.</p>
        <Button className="mt-3" variant="primary" onClick={() => workspace.setView('create')}>Back to Script</Button>
      </Card>
    );
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]" data-testid="storyboard-workbench">
      <div className="min-w-0 space-y-3">
        <Card className="p-3">
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              label="Pacing"
              value={settings.pacing}
              onChange={(value) => setSettings((prev) => ({ ...prev, pacing: value as Pacing }))}
              options={PACINGS.map((pacing) => ({ value: pacing, label: pacing[0].toUpperCase() + pacing.slice(1) }))}
            />
            <Badge icon="dot">{pictureCountFor(scenes.length, settings.pacing)} pictures</Badge>
            <Badge tone="tier" icon="info">{estimate ? `${formatUsd(estimate.low ?? estimate.amount)}–${formatUsd(estimate.high ?? estimate.amount)}` : 'cost…'}</Badge>
            <span className="text-caption text-text-muted">{formatTime(total)}</span>
            <span className="flex-1" />
            <Button variant="secondary" size="sm" onClick={() => void run('director', async () => api.shots.direct({ projectId: workspace.projectId, scenes: inputs, style: settings.mood }))} icon={<Icon name="shots" />}>Auto Director</Button>
            <label className="flex items-center gap-1 text-caption text-text-muted">Animate first
              <input type="number" min={0} className="w-16 rounded border border-border bg-surface px-1 py-0.5" value={animateSeconds} onChange={(e) => setAnimateSeconds(Number(e.target.value))} />
              s
            </label>
            <Button variant="ghost" size="sm" onClick={() => setSettings((prev) => ({ ...prev, source: 'ai' }))}>All to video</Button>
            <Button variant="ghost" size="sm" onClick={() => setSettings((prev) => ({ ...prev, source: 'stock' }))}>All to image</Button>
            <Button variant="primary" size="sm" disabled={busy !== null} onClick={() => void run('fill', async () => api.visuals.fill(controls))}>Fill all missing</Button>
            <Button variant="ghost" size="sm" onClick={() => workspace.sendToScript()}>Send back to script</Button>
            <Menu
              label="Selected scenes"
              items={[
                { id: 'regen', label: 'Regenerate selected', icon: 'refresh', onSelect: () => void Promise.all([...multi].map((idx) => { const group = snapshot?.plan.sceneMap[idx]?.group; return group === undefined ? Promise.resolve({ ok: true }) : api.visuals.regenerate({ ...controls, groupIndex: group }); })) },
                { id: 'source', label: 'Change source', icon: 'folder', onSelect: () => setSettings((prev) => ({ ...prev, source: prev.source === 'ai' ? 'stock' : 'ai' })) },
                { id: 'lock', label: 'Lock selected', icon: 'lock', onSelect: () => setLockedScenes((current) => new Set([...current, ...multi])) },
                { id: 'delete', label: 'Delete selected', icon: 'close', danger: true, onSelect: () => { let next = scenes; for (const idx of [...multi].sort((a, b) => b - a)) next = deleteScene(next, next.findIndex((s) => s.idx === idx), ctx); setScenes(next); setMulti(new Set()); } },
              ]}
            />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <SearchInput value={query} onChange={setQuery} placeholder="Search scenes" />
            <SegmentedControl label="Scene filter" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'empty', label: 'Missing' }, { value: 'ready', label: 'Ready' }]} />
          </div>
        </Card>

        {noProvider && (
          <Banner tone="warning" title="No picture provider is available" action={<div className="flex gap-1"><Button variant="secondary" size="sm" onClick={() => onNavigate?.('models')}>Open Models</Button><Button variant="ghost" size="sm" onClick={() => onNavigate?.('accounts')}>Cloud accounts</Button></div>}>
            Add a stock key or a cloud/local image engine before filling pictures.
          </Banner>
        )}
        {message && <Banner tone={message.tone} title={message.text} />}

        <div ref={scrollRef} className="max-h-[70vh] overflow-auto rounded-xl border border-border p-2" onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)} data-testid="scene-grid" tabIndex={0}
          onKeyDown={(event) => {
            if (!['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
            event.preventDefault();
            const index = filtered.findIndex((scene) => scene.idx === selectedIdx);
            const next = event.key === 'ArrowRight' ? index + 1 : event.key === 'ArrowLeft' ? index - 1 : event.key === 'ArrowDown' ? index + columns : index - columns;
            if (filtered[next]) select(filtered[next].idx, event.shiftKey);
          }}
        >
          <div style={{ height: rows * rowHeight }} className="relative">
            <div className="absolute left-0 right-0 grid gap-3 p-2" style={{ top: startRow * rowHeight, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
              {visible.map((scene) => {
                const asset = assetFor(scene.idx);
                const mapping = snapshot?.plan.sceneMap[scene.idx];
                const cast = scene.characterIds.map((id) => project.cast.find((c) => c.id === id)?.name ?? id);
                const place = scene.placeId ? (project.places.find((p) => p.id === scene.placeId)?.name ?? scene.placeId) : null;
                const status = asset ? 'ready' : busy === `regen-${scene.idx}` ? 'generating' : 'empty';
                const selectedCard = scene.idx === selectedIdx;
                const checked = multi.has(scene.idx);
                return (
                  <button key={scene.idx} type="button" data-testid={`scene-tile-${scene.idx}`} onClick={(e) => select(scene.idx, e.metaKey || e.ctrlKey)}
                    className={`overflow-hidden rounded-lg border text-left transition ${selectedCard ? 'border-primary ring-2 ring-primary/30' : checked ? 'border-primary/50' : 'border-border'} bg-surface`}>
                    <span className={`block ${settings.aspect === '9:16' ? 'aspect-[9/16]' : 'aspect-video'} bg-surface-raised`}>
                      {asset ? <img src={fileUrl(asset.path)} alt="" className="h-full w-full object-cover" /> : <span className="grid h-full place-items-center text-caption text-text-muted">No picture</span>}
                    </span>
                    <span className="block p-2">
                      <span className="flex items-center justify-between gap-1 text-caption"><span className="font-semibold">Scene {scene.idx + 1}</span><span>{formatTime(scene.estDurationSec)}</span></span>
                      <span className="mt-1 flex flex-wrap gap-1">
                        <Badge tone={status === 'ready' ? 'success' : status === 'generating' ? 'info' : 'neutral'} icon={status === 'ready' ? 'check' : 'dot'}>{status}</Badge>
                        {asset && <Badge tone="info" icon="info">{asset.source === 'ai' ? (asset.provider === 'comfyui-local' ? 'local AI' : 'cloud AI') : asset.source === 'upload' ? 'imported' : 'stock'}</Badge>}
                        {lockedScenes.has(scene.idx) && <Badge tone="warning" icon="lock">Locked</Badge>}
                      </span>
                      <span className="mt-1 block truncate text-[10px] text-text-muted">{scene.chapter}</span>
                      <span className="mt-1 flex flex-wrap gap-1">
                        {cast.slice(0, 2).map((name) => <Badge key={name} icon="person">{name}</Badge>)}
                        {place && <Badge icon="place">{place}</Badge>}
                        {mapping && <Badge icon="dot">{formatUsd((estimate?.amount ?? 0) / Math.max(1, estimate?.pictureCount ?? 1))}</Badge>}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          {filtered.length === 0 && <p className="p-4 text-body text-text-muted">No scenes match.</p>}
        </div>

        <Card className="p-3">
          <div className="flex items-center justify-between"><p className="text-caption text-text-muted">Filmstrip · {formatTime(total)}</p><Button variant="ghost" size="sm" onClick={() => setPlaying((v) => !v)} icon={<Icon name={playing ? 'pause' : 'play'} />}>{playing ? 'Pause' : 'Play'}</Button></div>
          <div className="relative mt-2 flex h-14 overflow-hidden rounded-md">
            {scenes.map((scene) => (
              <button key={scene.idx} type="button" onClick={() => select(scene.idx)} className={`relative min-w-6 border-r border-surface ${scene.idx === selectedIdx ? 'bg-primary/30' : 'bg-surface-raised'}`} style={{ width: `${(scene.estDurationSec / Math.max(1, total)) * 100}%` }} title={`Scene ${scene.idx + 1}`} />
            ))}
            <span className="pointer-events-none absolute bottom-0 top-0 border-l-2 border-danger" style={{ left: `${(playSec / Math.max(1, total)) * 100}%` }} />
          </div>
        </Card>
      </div>

      <aside className="space-y-3" data-testid="scene-inspector">
        {selected && (
          <>
            <Card className="p-3">
              <h3 className="text-section">Scene {selected.idx + 1}</h3>
              <label className="mt-2 block text-caption text-text-muted">Narration<textarea rows={3} className={FIELD} value={selected.narration} onChange={(e) => updateSelected({ narration: e.target.value })} /></label>
              <label className="mt-2 block text-caption text-text-muted">Image prompt<textarea rows={2} className={FIELD} value={selected.imgPrompt} onChange={(e) => updateSelected({ imgPrompt: e.target.value })} /></label>
              <PromptTagLinter
                prompt={`${selected.narration}\n${selected.imgPrompt}`}
                projectId={workspace.projectId}
                onRewrite={(next) => {
                  const [nar, ...rest] = next.split('\n');
                  updateSelected({
                    narration: nar ?? selected.narration,
                    imgPrompt: rest.join('\n') || selected.imgPrompt,
                  });
                }}
              />
              <div className="mt-2 flex flex-wrap gap-1">
                {selected.characterIds.map((id) => <Badge key={id} icon="person">{project.cast.find((c) => c.id === id)?.name ?? id}</Badge>)}
                {selected.placeId && <Badge icon="place">{project.places.find((p) => p.id === selected.placeId)?.name ?? selected.placeId}</Badge>}
              </div>
              <div className="mt-2 grid gap-1">
                <select className={FIELD} value="" onChange={(e) => e.target.value && updateSelected({ characterIds: [...selected.characterIds, e.target.value] })}><option value="">Add character…</option>{project.cast.filter((c) => !selected.characterIds.includes(c.id)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                <select className={FIELD} value={selected.placeId ?? ''} onChange={(e) => updateSelected({ placeId: e.target.value || null })}><option value="">No place</option>{project.places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
              </div>
            </Card>

            <Card className="p-3">
              <h3 className="text-section">Shot Builder</h3>
              <ShotBuilder shot={shotFor(selected.idx)} busy={busy !== null} onChange={async (values) => { await api.shots.set({ projectId: workspace.projectId, sceneIdx: selected.idx, values }); await load(); }} onPreset={async (id) => { await api.shots.applyPreset({ projectId: workspace.projectId, sceneIdx: selected.idx, presetId: id }); await load(); }} />
            </Card>

            <Card className="p-3">
              <h3 className="text-section">Source</h3>
              <SegmentedControl label="This scene source" value={variantSource[selected.idx] ?? settings.source} onChange={(value) => setVariantSource((current) => ({ ...current, [selected.idx]: value as VisualSource }))} options={SOURCES.map((source) => ({ value: source, label: source }))} />
              <p className="mt-1 text-caption text-text-muted">{snapshot?.estimate.provider ?? 'No provider'} · {snapshot?.estimate.model ?? '—'} · {formatUsd(snapshot?.estimate.amount ?? 0)}</p>
              <div className="mt-2 flex flex-wrap gap-1">
                {(['Generate image', 'Generate clip', 'Regenerate', 'Copy prompt', 'Split', 'Merge', 'Delete', 'Lock'] as const).map((label) => (
                  <Button key={label} variant={label === 'Delete' ? 'danger' : 'secondary'} size="sm" onClick={() => void actionFor(label)}>{label}</Button>
                ))}
              </div>
              <Menu label="Import media" items={[{ id: 'image', label: 'Import my image', icon: 'folder', onSelect: () => void actionFor('Import image') }, { id: 'clip', label: 'Import my clip', icon: 'play', onSelect: () => void actionFor('Import clip') }]} />
            </Card>

            <Card className="p-3">
              <h3 className="text-section">Variants</h3>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {assets.filter((asset) => asset.groupIndex === snapshot?.plan.sceneMap[selected.idx]?.group).sort((a, b) => b.createdAt - a.createdAt).slice(0, 4).map((asset) => (
                  <button key={asset.path} type="button" className="overflow-hidden rounded border border-border" title={asset.prompt} onClick={() => setMessage({ tone: 'info', text: 'This variant is already the current picture.' })}>
                    <img src={fileUrl(asset.path)} alt="" className="aspect-video w-full object-cover" />
                    <span className="block p-1 text-[10px]">Use this</span>
                  </button>
                ))}
              </div>
            </Card>
          </>
        )}
      </aside>
    </div>
  );

  async function actionFor(label: string): Promise<void> {
    if (!selected) return;
    const group = snapshot?.plan.sceneMap[selected.idx]?.group;
    if (label === 'Generate image' || label === 'Regenerate') {
      if (group === undefined) return;
      await run('regen', () => api.visuals.regenerate({ ...controls, groupIndex: group }));
    } else if (label === 'Generate clip' || label === 'Import clip') {
      if (group === undefined) return;
      await run('clip', () => api.visuals.importClip({ ...controls, groupIndex: group }));
    } else if (label === 'Import image') {
      if (group === undefined) return;
      await run('upload', () => api.visuals.upload({ ...controls, groupIndex: group }));
    } else if (label === 'Copy prompt') {
      const prompt = snapshot?.plan.groups[group ?? 0]?.prompt ?? selected.imgPrompt;
      void navigator.clipboard.writeText(copyPromptText(prompt, settings)).then(() => setMessage({ tone: 'success', text: 'Prompt copied.' })).catch(() => setMessage({ tone: 'danger', text: 'Could not copy the prompt.' }));
    } else if (label === 'Split') {
      setScenes(splitScene(scenes, scenes.indexOf(selected), ctx));
    } else if (label === 'Merge') {
      const index = scenes.indexOf(selected);
      if (index < scenes.length - 1) setScenes(mergeScenes(scenes, index, ctx));
    } else if (label === 'Delete') {
      setScenes(deleteScene(scenes, scenes.indexOf(selected), ctx));
    } else if (label === 'Lock') {
      setLockedScenes((current) => { const next = new Set(current); if (next.has(selected.idx)) next.delete(selected.idx); else next.add(selected.idx); return next; });
    }
  }
}

function ShotBuilder({
  shot,
  busy,
  onChange,
  onPreset,
}: {
  shot: SceneShot | undefined;
  busy: boolean;
  onChange(values: ShotValues): Promise<void>;
  onPreset(id: (typeof SHOT_PRESETS)[number]['id']): Promise<void>;
}) {
  const [draft, setDraft] = useState<ShotValues>({ size: shot?.size ?? 'medium', angle: shot?.angle ?? 'eye-level', lens: shot?.lens ?? '35mm', light: shot?.light ?? 'natural', motion: shot?.motion ?? 'static' });
  useEffect(() => {
    if (!shot) return;
    setDraft({ size: shot.size, angle: shot.angle, lens: shot.lens, light: shot.light, motion: shot.motion });
  }, [shot]);
  const select = <K extends keyof ShotValues>(key: K, options: readonly ShotValues[K][]) => (
    <select className={FIELD} value={draft[key]} onChange={(e) => setDraft((prev) => ({ ...prev, [key]: e.target.value as ShotValues[K] }))}>
      {options.map((value) => <option key={value} value={value}>{value}</option>)}
    </select>
  );
  return (
    <div className="mt-2 grid gap-1">
      {select('size', SHOT_SIZES)}
      {select('angle', SHOT_ANGLES)}
      {select('lens', SHOT_LENSES)}
      {select('light', SHOT_LIGHTS)}
      {select('motion', SHOT_MOTIONS)}
      <Button size="sm" disabled={busy} onClick={() => void onChange(draft)}>Save shot</Button>
      <div className="flex flex-wrap gap-1">{SHOT_PRESETS.map((preset) => <Button key={preset.id} variant="ghost" size="sm" disabled={busy} onClick={() => void onPreset(preset.id)}>{preset.id.replace(/-/g, ' ')}</Button>)}</div>
    </div>
  );
}


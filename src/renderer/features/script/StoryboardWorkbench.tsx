import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Pacing, VisualAssetInfo, VisualControls, VisualSettings, VisualSource, VisualsSnapshot } from '../../../shared/visuals';
import { sceneClipSlot } from '../../../shared/visuals';
import type { SceneShot, ShotsSnapshot, ShotValues } from '../../../shared/shots';
import { SHOT_ANGLES, SHOT_LENSES, SHOT_LIGHTS, SHOT_MOTIONS, SHOT_SIZES } from '../../../shared/shots';
import { SHOT_PRESETS } from '../../../core/shots/presets';
import PromptTagLinter from '../../components/PromptTagLinter';
import { DetailsSection, readableProviderError } from '../../components/Page';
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
import { mediaUrlFor } from '../../../shared/media';

const PACINGS: Pacing[] = ['fast', 'normal', 'calm'];
const SOURCES: VisualSource[] = ['auto', 'stock', 'ai'];
const FIELD = 'mt-1 w-full rounded-lg border border-border bg-surface px-2 py-1 text-caption text-text';

function isVideo(path: string): boolean {
  return /\.(mp4|mov|webm|mkv|m4v)$/i.test(path);
}

function pictureCountFor(scenes: number, pacing: Pacing): number {
  return Math.ceil(scenes / (pacing === 'fast' ? 1 : pacing === 'normal' ? 2 : 3));
}

function formatTime(sec: number): string {
  const rounded = Math.floor(sec);
  return `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, '0')}`;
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
  const [playSec, setPlaySec] = useState<number | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'info' | 'warning' | 'danger' | 'success'; text: string } | null>(null);
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [clipSeconds, setClipSeconds] = useState(6);
  const [variantSource, setVariantSource] = useState<Record<number, VisualSource>>({});
  const total = scenes.reduce((sum, scene) => sum + scene.estDurationSec, 0);
  const ctx = useMemo<EntityContext>(() => ({ cast: project.cast, places: project.places }), [project.cast, project.places]);
  const declarations = useMemo(() => [
    ...project.cast.map(({ name }) => ({ name, type: 'character' as const })),
    ...project.places.map(({ name }) => ({ name, type: 'place' as const })),
  ], [project.cast, project.places]);
  const selected = scenes.find((scene) => scene.idx === selectedIdx) ?? scenes[0] ?? null;

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setPlaySec((value) => Math.min(total, (value ?? 0) + 0.1)), 100);
    return () => clearInterval(timer);
  }, [playing, total]);

  useEffect(() => {
    if (playSec !== null && playSec >= total) setPlaying(false);
  }, [playSec, total]);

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
    return assets.find((asset) => asset.groupIndex === sceneClipSlot(sceneIdx))
      ?? (map ? assets.find((asset) => asset.groupIndex === map.group) : undefined);
  };
  const shotFor = (sceneIdx: number): SceneShot | undefined => shots?.shots.find((shot) => shot.sceneIdx === sceneIdx);

  const run = async (label: string, action: () => Promise<{ ok: boolean; error?: string | { message: string } }>) => {
    setBusy(label);
    setMessage(null);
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
    setPlaying(false);
    setPlaySec(null);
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
  const estimate = snapshot?.estimate;
  const messageTitle = message?.tone === 'danger' ? readableProviderError(message.text) : message?.text;
  const noProvider = snapshot ? !snapshot.stockReady && !snapshot.aiReady && scenes.some((scene) => !assetFor(scene.idx)) : false;
  const sceneTimes = scenes.reduce<number[]>((starts, scene) => {
    starts.push((starts.at(-1) ?? 0) + scene.estDurationSec);
    return starts;
  }, []);
  const selectedPosition = selected ? scenes.indexOf(selected) : 0;
  const selectedTime = sceneTimes[selectedPosition - 1] ?? 0;
  const cursor = Math.min(playSec ?? selectedTime, total);
  const activePosition = sceneTimes.findIndex((end) => cursor < end);
  const preview = playSec === null ? selected : scenes[activePosition < 0 ? scenes.length - 1 : activePosition];
  const previewAsset = preview ? assetFor(preview.idx) : undefined;

  if (scenes.length === 0) {
    return (
      <Card>
        <p className="text-body text-text-muted">No scenes yet. Write a script first.</p>
        <Button className="mt-3" variant="primary" onClick={() => workspace.setView('create')}>Back to Script</Button>
      </Card>
    );
  }

  return (
    <div className={`grid items-start gap-4 ${inspectorOpen ? 'lg:grid-cols-[minmax(0,1fr)_minmax(240px,30%)]' : ''}`} data-testid="storyboard-workbench">
      <div className="min-w-0 space-y-3">
        <section aria-label="Storyboard preview" className="overflow-hidden rounded-lg border border-border bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <div className="flex items-baseline gap-3">
              <h2 className="text-section font-semibold">Storyboard</h2>
              <span className="text-caption text-text-muted">{scenes.length} {scenes.length === 1 ? 'scene' : 'scenes'}</span>
            </div>
            <Button variant="ghost" size="sm" aria-expanded={inspectorOpen} aria-controls="storyboard-inspector" onClick={() => setInspectorOpen((open) => !open)}>
              {inspectorOpen ? 'Hide scene details' : 'Show scene details'}
            </Button>
          </div>
          <div className="grid aspect-video max-h-[38vh] w-full place-items-center overflow-hidden bg-[#141210] text-[#ebe0d5]">
            {previewAsset && isVideo(previewAsset.path) ? (
              <video key={previewAsset.path} src={mediaUrlFor(previewAsset.path)} controls playsInline preload="metadata" aria-label="Scene clip" className="h-full min-h-0 w-full object-contain" />
            ) : previewAsset ? (
              <img key={previewAsset.path} src={mediaUrlFor(previewAsset.path)} alt={`Scene ${(preview?.idx ?? 0) + 1} visual`} className="h-full min-h-0 w-full object-contain" />
            ) : (
              <div className="grid justify-items-center gap-2 p-6 text-center">
                <Icon name="shots" className="h-7 w-7 text-[#ffc18a]" />
                <span className="text-body font-semibold">Scene {(preview?.idx ?? 0) + 1}</span>
                <span className="text-caption">Generate or import media to preview this scene.</span>
              </div>
            )}
          </div>
          <div className="flex items-center gap-3 border-t border-border px-3 py-2">
            <Button variant="ghost" size="sm" onClick={() => {
              if (playing) setPlaying(false);
              else {
                setPlaySec(cursor >= total ? 0 : cursor);
                setPlaying(true);
              }
            }} icon={<Icon name={playing ? 'pause' : 'play'} />}>{playing ? 'Pause' : 'Play storyboard'}</Button>
            <input className="min-w-0 flex-1 accent-primary" type="range" aria-label="Storyboard position" min={0} max={total || 1} step={0.1} value={cursor} onChange={(event) => setPlaySec(Number(event.target.value))} />
            <span className="shrink-0 text-caption tabular-nums text-text-muted">{formatTime(cursor)} / {formatTime(total)}</span>
          </div>
        </section>
        <div className="scrollbar-thin flex gap-2 overflow-x-auto rounded-lg border border-border bg-surface p-2" aria-label="Scene filmstrip" data-testid="scene-grid" tabIndex={0}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
            event.preventDefault();
            const index = filtered.findIndex((scene) => scene.idx === selectedIdx);
            const next = filtered[index + (event.key === 'ArrowRight' ? 1 : -1)];
            if (next) {
              select(next.idx, event.shiftKey);
              event.currentTarget.querySelector<HTMLButtonElement>(`[data-testid="scene-tile-${next.idx}"]`)?.focus();
            }
          }}
        >
              {filtered.map((scene) => {
                const asset = assetFor(scene.idx);
                const selectedCard = scene.idx === selectedIdx;
                const checked = multi.has(scene.idx);
                return (
                  <button key={scene.idx} type="button" data-testid={`scene-tile-${scene.idx}`} aria-pressed={selectedCard || checked} onClick={(e) => select(scene.idx, e.metaKey || e.ctrlKey)}
                    className={`w-40 shrink-0 overflow-hidden rounded-md border bg-surface text-left transition-colors hover:bg-surface-raised ${selectedCard ? 'border-primary ring-1 ring-primary' : checked ? 'border-primary/50' : 'border-border'}`}>
                    <span className="block aspect-video bg-surface-raised">
                      {asset && !isVideo(asset.path) ? <img src={mediaUrlFor(asset.path)} loading="lazy" alt="" className="h-full w-full object-cover" /> : <span className="grid h-full place-items-center text-caption text-text-muted">{asset ? 'Video clip' : 'No picture'}</span>}
                    </span>
                    <span className="block p-2">
                      <span className="flex items-center justify-between gap-1 text-caption"><span className="font-semibold">Scene {scene.idx + 1}</span><span>{formatTime(scene.estDurationSec)}</span></span>
                      <span className="mt-1 block truncate text-caption text-text-muted">{lockedScenes.has(scene.idx) ? 'Locked' : scene.chapter || 'Untitled scene'}</span>
                    </span>
                  </button>
                );
              })}
          {filtered.length === 0 && <p className="p-4 text-body text-text-muted">No scenes match.</p>}
        </div>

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
            <Button variant="primary" size="sm" disabled={busy !== null} onClick={() => void run('fill', async () => api.visuals.fill(controls))}>Fill missing pictures</Button>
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
            Connect a picture source to fill scenes automatically. You can also import your own pictures.
          </Banner>
        )}
        {message && messageTitle && (
          <Banner tone={message.tone} title={messageTitle}>
            {messageTitle !== message.text && <DetailsSection label="Technical details" className="mt-2">
              <p className="whitespace-pre-wrap break-words">{message.text}</p>
            </DetailsSection>}
          </Banner>
        )}

      </div>

      <aside id="storyboard-inspector" aria-label="Scene details" hidden={!inspectorOpen} className="min-w-0 space-y-3" data-testid="scene-inspector">
        {selected && (
          <>
            <Card className="p-3">
              <h3 className="text-section">Scene {selected.idx + 1}</h3>
              <label className="mt-2 block text-caption text-text-muted">Narration<textarea rows={3} className={FIELD} value={selected.narration} onChange={(e) => updateSelected({ narration: e.target.value })} /></label>
              <label className="mt-2 block text-caption text-text-muted">Image prompt<textarea rows={2} className={FIELD} value={selected.imgPrompt} onChange={(e) => updateSelected({ imgPrompt: e.target.value })} /></label>
              <PromptTagLinter
                prompt={`${selected.narration}\n${selected.imgPrompt}`}
                projectId={workspace.projectId}
                declarations={declarations}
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
              <h3 className="text-section">Source</h3>
              <SegmentedControl label="This scene source" value={variantSource[selected.idx] ?? settings.source} onChange={(value) => setVariantSource((current) => ({ ...current, [selected.idx]: value as VisualSource }))} options={SOURCES.map((source) => ({ value: source, label: source }))} />

              <div className="mt-2 flex flex-wrap gap-1">
                {(['Generate image', 'Regenerate', 'Copy prompt', 'Split', 'Merge', 'Delete', 'Lock'] as const).map((label) => (
                  <Button key={label} disabled={busy !== null} variant={label === 'Delete' ? 'danger' : 'secondary'} size="sm" onClick={() => void actionFor(label)}>{label}</Button>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1 text-caption text-text-muted">
                  Clip length
                  <input type="number" min={3} max={15} step={1} className="w-14 rounded border border-border bg-surface px-1 py-0.5"
                    value={clipSeconds} onChange={(e) => setClipSeconds(Number(e.target.value))} />
                  s
                </label>
                <Button variant="primary" size="sm" disabled={busy !== null} onClick={() => void actionFor('Generate clip')}>
                  {busy === 'clip' ? 'Generating clip…' : 'Generate clip'}
                </Button>
                <Button variant="secondary" size="sm" disabled={busy !== null} onClick={() => void actionFor('Generate with references')}>
                  Generate with reference images
                </Button>
              </div>
              <Menu label="Import media" items={[{ id: 'image', label: 'Import my image', icon: 'folder', onSelect: () => void actionFor('Import image') }, { id: 'clip', label: 'Import my clip', icon: 'play', onSelect: () => void actionFor('Import clip') }]} />
              <DetailsSection label="Picture source details" className="mt-3 border-t border-border pt-2" testId="storyboard-source-details">
                <p className="text-caption text-text-muted">
                  {snapshot?.estimate.provider ?? 'No provider'} · {snapshot?.estimate.model ?? '—'} · {formatUsd(snapshot?.estimate.amount ?? 0)}
                </p>
              </DetailsSection>
            </Card>

            <Card className="p-3">
              <DetailsSection label="Camera and shot settings" testId="storyboard-camera-settings">
                <ShotBuilder shot={shotFor(selected.idx)} busy={busy !== null}
                  onChange={async (values) => { await api.shots.set({ projectId: workspace.projectId, sceneIdx: selected.idx, values }); await load(); }}
                  onPreset={async (id) => { await api.shots.applyPreset({ projectId: workspace.projectId, sceneIdx: selected.idx, presetId: id }); await load(); }} />
              </DetailsSection>
            </Card>

            <Card className="p-3">
              <h3 className="text-section">Variants</h3>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {assets.filter((asset) => asset.groupIndex === snapshot?.plan.sceneMap[selected.idx]?.group).sort((a, b) => b.createdAt - a.createdAt).slice(0, 4).map((asset) => (
                  <button key={asset.path} type="button" className="overflow-hidden rounded border border-border" title={asset.prompt} onClick={() => setMessage({ tone: 'info', text: 'This variant is already the current picture.' })}>
                    {isVideo(asset.path) ? <span className="grid aspect-video place-items-center text-caption text-text-muted">Video clip</span> : <img src={mediaUrlFor(asset.path)} alt="" className="aspect-video w-full object-cover" />}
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
    } else if (label === 'Generate clip' || label === 'Generate with references') {
      await run('clip', () => api.visuals.generateClip({
        ...controls, sceneIdx: selected.idx, seconds: clipSeconds, pickReferences: label === 'Generate with references',
      }));
    } else if (label === 'Import clip') {
      if (group === undefined) return;
      await run('clip', () => api.visuals.importClip({ ...controls, groupIndex: group, sceneIdx: selected.idx }));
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


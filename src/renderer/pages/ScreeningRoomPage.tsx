import { useCallback, useEffect, useState } from 'react';
import type {
  ScreeningEpisode,
  ScreeningExportFormat,
  ScreeningScene,
} from '../../shared/screening';
import type { ScriptWorkspace } from '../features/script/useScriptWorkspace';
import TimelineEditor from '../features/render/TimelineEditor';
import { getApi } from '../lib/bridge';
import Button from '../components/Button';
import ExportDisclosureCard from '../components/ExportDisclosureCard';
import { Card, CardTitle, PageHeader } from '../components/Page';

export interface ScreeningRoomPageProps {
  workspace: ScriptWorkspace;
}

export default function ScreeningRoomPage({ workspace }: ScreeningRoomPageProps) {
  const api = getApi();
  const [tab, setTab] = useState<'screening' | 'editor'>('screening');
  const [episodes, setEpisodes] = useState<ScreeningEpisode[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedSceneIdx, setSelectedSceneIdx] = useState<number | null>(null);
  const [compareLeftId, setCompareLeftId] = useState<string>('');
  const [compareRightId, setCompareRightId] = useState<string>('');
  const [timelineContractJson, setTimelineContractJson] = useState('');
  const [showContract, setShowContract] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const list = await api.screening.list();
    setEpisodes(list);
    if (!selectedId && list.length > 0) {
      setSelectedId(list[0]!.id);
    }
  }, [api, selectedId]);

  useEffect(() => {
    void load();
  }, [load]);

  const activeEpisode = episodes.find((e) => e.id === selectedId) ?? null;
  const activeScene: ScreeningScene | null =
    activeEpisode?.scenes.find((s) => s.sceneIndex === selectedSceneIdx) ??
    activeEpisode?.scenes[0] ??
    null;

  useEffect(() => {
    if (!activeScene) return;
    setCompareLeftId(activeScene.takes[0]?.takeId ?? '');
    setCompareRightId(
      activeScene.takes[activeScene.takes.length - 1]?.takeId ?? activeScene.takes[0]?.takeId ?? '',
    );
  }, [activeScene]);

  const updateEpisodeInList = (ep: ScreeningEpisode) => {
    setEpisodes((prev) => prev.map((item) => (item.id === ep.id ? ep : item)));
  };

  const handleApproveScene = async (sceneIndex: number) => {
    if (!activeEpisode) return;
    setError(null);
    const res = await api.screening.approveScene({ episodeId: activeEpisode.id, sceneIndex });
    if (res.ok && res.episode) {
      updateEpisodeInList(res.episode);
      setStatus(`Scene ${sceneIndex} approved.`);
    } else {
      setError(res.error ?? 'Could not approve scene.');
    }
  };

  const handleRegenerateScene = async (sceneIndex: number) => {
    if (!activeEpisode) return;
    setError(null);
    setBusy(`regen-${sceneIndex}`);
    try {
      const res = await api.screening.regenerateScene({
        episodeId: activeEpisode.id,
        sceneIndex,
      });
      if (res.ok && res.episode) {
        updateEpisodeInList(res.episode);
        setSelectedSceneIdx(sceneIndex);
        setStatus(`Regenerated Scene ${sceneIndex} (Take ${res.take?.takeNumber ?? 'new'}).`);
      } else {
        setError(res.error ?? 'Regeneration failed.');
      }
    } finally {
      setBusy(null);
    }
  };

  const handleSelectTake = async (sceneIndex: number, takeId: string) => {
    if (!activeEpisode) return;
    const res = await api.screening.selectTake({
      episodeId: activeEpisode.id,
      sceneIndex,
      takeId,
    });
    if (res.ok && res.episode) {
      updateEpisodeInList(res.episode);
      setStatus(`Set active take for Scene ${sceneIndex}.`);
    }
  };

  const handleApproveEpisode = async () => {
    if (!activeEpisode) return;
    const res = await api.screening.approveEpisode(activeEpisode.id);
    if (res.ok && res.episode) {
      updateEpisodeInList(res.episode);
      setStatus(`Episode "${res.episode.title}" marked approved.`);
    }
  };

  const handleExport = async (format: ScreeningExportFormat) => {
    if (!activeEpisode) return;
    const res = await api.screening.exportEpisode({ episodeId: activeEpisode.id, format });
    if (res.ok && res.result) {
      setStatus(`Exported ${format} (${res.result.bytes} bytes) → ${res.result.path}`);
    } else {
      setError(res.error ?? `Export ${format} failed.`);
    }
  };

  const handleExportTimelineContract = async () => {
    if (!activeEpisode) return;
    const res = await api.screening.exportTimelineJson(activeEpisode.id);
    if (res.ok && res.json) {
      setTimelineContractJson(res.json);
      setShowContract(true);
      setStatus('Exported stable timeline JSON contract (lowend-timeline-v1).');
    } else {
      setError(res.error ?? 'Timeline JSON export failed.');
    }
  };

  const handleImportTimelineContract = async () => {
    if (!activeEpisode || !timelineContractJson.trim()) return;
    const res = await api.screening.importTimelineJson({
      episodeId: activeEpisode.id,
      json: timelineContractJson,
    });
    if (res.ok && res.episode) {
      updateEpisodeInList(res.episode);
      setShowContract(false);
      setStatus('Imported timeline JSON contract into episode.');
    } else {
      setError(res.error ?? 'Invalid timeline JSON contract.');
    }
  };

  const leftTake = activeScene?.takes.find((t) => t.takeId === compareLeftId) ?? null;
  const rightTake = activeScene?.takes.find((t) => t.takeId === compareRightId) ?? null;
  const activeTake =
    activeScene?.takes.find((t) => t.takeId === activeScene.activeTakeId) ??
    activeScene?.takes[0] ??
    null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader
          title="Screening Room"
          lede="Review rendered episodes, regenerate individual scenes, compare takes side by side, approve & export, or open the reserved Timeline Editor."
        />
        <div className="flex gap-1 rounded-lg border border-border p-1">
          <button
            type="button"
            onClick={() => setTab('screening')}
            className={`rounded-md px-3 py-1 text-xs font-medium ${
              tab === 'screening' ? 'bg-primary text-primary-contrast' : 'text-text-muted'
            }`}
          >
            Screening Room
          </button>
          <button
            type="button"
            onClick={() => setTab('editor')}
            className={`rounded-md px-3 py-1 text-xs font-medium ${
              tab === 'editor' ? 'bg-primary text-primary-contrast' : 'text-text-muted'
            }`}
          >
            Editor (Timeline)
          </button>
        </div>
      </div>

      {error && <p className="text-xs text-danger">{error}</p>}
      {status && <p className="text-xs text-success">{status}</p>}

      {tab === 'editor' ? (
        <div className="space-y-4">
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Reserved Editor — Stable Timeline JSON Contract</CardTitle>
                <p className="text-xs text-text-muted">
                  Uses the existing Step 20 TimelineEditor with import/export schema{' '}
                  <code>lowend-timeline-v1</code>.
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="default"
                  disabled={!activeEpisode}
                  onClick={() => void handleExportTimelineContract()}
                >
                  Export Timeline JSON
                </Button>
                <Button variant="default" onClick={() => setShowContract((v) => !v)}>
                  Import Timeline JSON
                </Button>
              </div>
            </div>

            {showContract && (
              <div className="mt-3 space-y-2">
                <textarea
                  rows={6}
                  className="w-full rounded-lg border border-border bg-white p-2 font-mono text-xs dark:border-border dark:bg-surface dark:text-text"
                  value={timelineContractJson}
                  onChange={(e) => setTimelineContractJson(e.target.value)}
                  placeholder="Paste lowend-timeline-v1 JSON here..."
                />
                <Button
                  variant="primary"
                  disabled={!activeEpisode}
                  onClick={() => void handleImportTimelineContract()}
                >
                  Apply Imported Timeline
                </Button>
              </div>
            )}
          </Card>

          <TimelineEditor workspace={workspace} />
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-4">
            <CardTitle>Episodes ({episodes.length})</CardTitle>
            {episodes.length === 0 ? (
              <Card>
                <p className="text-xs text-text-muted">
                  No rendered episodes yet. Submit an episode from Director Studio Part 7.
                </p>
              </Card>
            ) : (
              episodes.map((ep) => (
                <div
                  key={ep.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedId(ep.id)}
                  onKeyDown={(e) => e.key === 'Enter' && setSelectedId(ep.id)}
                  className={`cursor-pointer rounded-xl border p-3 text-xs transition-colors ${
                    selectedId === ep.id
                      ? 'border-primary bg-primary/5'
                      : 'border-border bg-white hover:border-primary/50 dark:border-border dark:bg-surface'
                  }`}
                >
                  <div className="flex items-center justify-between font-medium">
                    <span>
                      S{ep.seasonNumber}E{ep.episodeNumber} · {ep.title}
                    </span>
                    <span className={ep.approved ? 'text-success' : 'text-text-muted'}>
                      {ep.approved ? 'Approved' : 'In Review'}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-text-muted">
                    {ep.scenes.length} scene(s) · {ep.modelId}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="space-y-4 lg:col-span-8">
            {activeEpisode && (
              <>
                <Card>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle>
                      Player — {activeEpisode.title}{' '}
                      {activeEpisode.approved ? '(Approved)' : '(In Review)'}
                    </CardTitle>
                    <Button variant="primary" onClick={() => void handleApproveEpisode()}>
                      Mark Episode Approved
                    </Button>
                  </div>
                  <div className="mt-3 rounded-lg border border-border/80 bg-black/5 p-3 dark:bg-black/30">
                    {activeTake?.clipPath || activeEpisode.stitchedVideoPath ? (
                      <video
                        controls
                        className="max-h-64 w-full rounded"
                        src={activeTake?.clipPath ?? activeEpisode.stitchedVideoPath ?? undefined}
                      />
                    ) : (
                      <div className="text-xs text-text-muted">No playable clip path yet.</div>
                    )}
                    <div className="mt-2 text-[11px] text-text-muted">
                      Stitched episode: <code>{activeEpisode.stitchedVideoPath ?? 'none'}</code>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-medium text-text-muted">Export:</span>
                    {(
                      ['mp4', 'timeline_json', 'fcpxml', 'premiere', 'edl', 'srt'] as const
                    ).map((fmt) => (
                      <Button key={fmt} variant="ghost" onClick={() => void handleExport(fmt)}>
                        {fmt}
                      </Button>
                    ))}
                  </div>
                  <ExportDisclosureCard />
                </Card>

                <Card>
                  <CardTitle>Scenes ({activeEpisode.scenes.length})</CardTitle>
                  <div className="mt-3 space-y-2">
                    {activeEpisode.scenes.map((sc) => (
                      <div
                        key={sc.sceneIndex}
                        className={`rounded-lg border p-3 text-xs ${
                          activeScene?.sceneIndex === sc.sceneIndex
                            ? 'border-primary/60 bg-primary/5'
                            : 'border-border/80'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedSceneIdx(sc.sceneIndex)}
                            className="text-left font-semibold hover:underline"
                          >
                            Scene {sc.sceneIndex}: {sc.title} · {sc.takes.length} take(s){' '}
                            {sc.approved ? '✓ Approved' : ''}
                          </button>
                          <div className="flex gap-2">
                            <Button
                              variant="default"
                              onClick={() => void handleApproveScene(sc.sceneIndex)}
                            >
                              Approve Scene
                            </Button>
                            <Button
                              variant="default"
                              disabled={busy === `regen-${sc.sceneIndex}`}
                              onClick={() => void handleRegenerateScene(sc.sceneIndex)}
                            >
                              {busy === `regen-${sc.sceneIndex}`
                                ? 'Regenerating…'
                                : 'Regenerate Scene'}
                            </Button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </Card>

                {activeScene && activeScene.takes.length > 0 && (
                  <Card>
                    <CardTitle>
                      Compare Takes Side by Side — Scene {activeScene.sceneIndex}
                    </CardTitle>
                    <div className="mt-3 grid gap-4 sm:grid-cols-2">
                      {[
                        {
                          label: 'Take A',
                          value: compareLeftId,
                          setValue: setCompareLeftId,
                          take: leftTake,
                        },
                        {
                          label: 'Take B',
                          value: compareRightId,
                          setValue: setCompareRightId,
                          take: rightTake,
                        },
                      ].map((side) => (
                        <div
                          key={side.label}
                          className="space-y-2 rounded-lg border border-border/80 p-3 text-xs"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold">{side.label}</span>
                            <select
                              aria-label={`${side.label} selector`}
                              value={side.value}
                              onChange={(e) => side.setValue(e.target.value)}
                              className="rounded border border-border bg-white px-2 py-1 text-xs dark:border-border dark:bg-surface dark:text-text"
                            >
                              {activeScene.takes.map((t) => (
                                <option key={t.takeId} value={t.takeId}>
                                  Take #{t.takeNumber} ({t.modelId})
                                </option>
                              ))}
                            </select>
                          </div>
                          {side.take && (
                            <>
                              <video controls className="w-full rounded" src={side.take.clipPath} />
                              <div className="text-[11px] text-text-muted">
                                Provider: {side.take.provider} · {side.take.durationSec}s
                              </div>
                              <div className="truncate font-mono text-[11px] text-text-muted">
                                {side.take.clipPath}
                              </div>
                              <Button
                                variant={
                                  activeScene.activeTakeId === side.take.takeId
                                    ? 'primary'
                                    : 'default'
                                }
                                onClick={() =>
                                  void handleSelectTake(activeScene.sceneIndex, side.take!.takeId)
                                }
                              >
                                {activeScene.activeTakeId === side.take.takeId
                                  ? 'Active Take'
                                  : 'Set Active Take'}
                              </Button>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  </Card>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

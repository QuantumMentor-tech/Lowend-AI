// Scene list editor. Two separate things live here and are deliberately kept
// apart: the scene text (owned by the workspace, with undo/redo) and the
// per-scene overrides (owned by the database, applied by the worker). An override
// changes one scene without touching the script.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Scene } from '../../../core/script';
import type { SceneEditSnapshot, SceneOverride } from '../../../shared/scene-edit';
import { MAX_SCENE_OVERRIDE_SEC, MIN_SCENE_OVERRIDE_SEC } from '../../../shared/scene-edit';
import type { JobInfo } from '../../../shared/types';
import { projectLock } from '../../../core/jobs/lock';
import { formatDuration, t } from '../../i18n';
import { getApi } from '../../lib/bridge';
import Button from '../../components/Button';
import PromptTagLinter from '../../components/PromptTagLinter';
import { Card, CardTitle } from '../../components/Page';

const FIELD =
  'rounded-lg border border-border bg-white px-2 py-1 text-xs dark:border-border dark:bg-surface dark:text-text';
const LABEL = 'text-[11px] uppercase tracking-wide text-text-muted';

export interface SceneEditorProps {
  projectId: string;
  scenes: Scene[];
  onChange(scenes: Scene[]): void;
  /** Live job list, used to derive the build lock without a second poll. */
  jobs: JobInfo[];
}

interface History {
  past: Scene[][];
  present: Scene[];
  future: Scene[][];
}

const HISTORY_LIMIT = 50;

function pushHistory(history: History, next: Scene[]): History {
  return {
    past: [...history.past, history.present].slice(-HISTORY_LIMIT),
    present: next,
    future: [],
  };
}

function lockOf(jobs: JobInfo[], projectId: string) {
  return projectLock(jobs, projectId);
}

export default function SceneEditor({ projectId, scenes, onChange, jobs }: SceneEditorProps) {
  const api = getApi();
  const [history, setHistory] = useState<History>({ past: [], present: scenes, future: [] });
  const [snapshot, setSnapshot] = useState<SceneEditSnapshot | null>(null);
  const [queued, setQueued] = useState<{ id: string; label: string; createdAt: number }[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const lock = useMemo(() => lockOf(jobs, projectId), [jobs, projectId]);

  // A storyboard rebuilt from the script replaces the history wholesale: undoing
  // into a previous script's scenes would be nonsense.
  useEffect(() => {
    setHistory({ past: [], present: scenes, future: [] });
  }, [scenes]);

  const load = useCallback(async () => {
    try {
      const next = await api.sceneEdit.state(projectId);
      setSnapshot(next);
      const pending = await api.sceneEdit.queued(projectId);
      setQueued(pending.edits);
    } catch {
      setSnapshot(null);
    }
  }, [api, projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Unlocking flushes the queue automatically, so a queued edit is not forgotten.
  useEffect(() => {
    if (lock.locked) return;
    void api.sceneEdit
      .flush(projectId)
      .then((result) => {
        if (result.applied > 0) {
          setMessage({ tone: 'ok', text: t('build.flushed', { count: result.applied }) });
          void load();
        }
      })
      .catch(() => undefined);
  }, [api, lock.locked, projectId, load]);

  const commit = (next: Scene[]) => {
    setHistory((prev) => pushHistory(prev, next));
    onChange(next);
  };

  const undo = () => {
    setHistory((prev) => {
      const last = prev.past[prev.past.length - 1];
      if (!last) return prev;
      onChange(last);
      return { past: prev.past.slice(0, -1), present: last, future: [prev.present, ...prev.future] };
    });
  };

  const redo = () => {
    setHistory((prev) => {
      const next = prev.future[0];
      if (!next) return prev;
      onChange(next);
      return { past: [...prev.past, prev.present], present: next, future: prev.future.slice(1) };
    });
  };

  const patchScene = (index: number, patch: Partial<Scene>) => {
    const next = history.present.map((scene, i) => (i === index ? { ...scene, ...patch } : scene));
    commit(next);
  };

  const overrideFor = (sceneIdx: number): SceneOverride => snapshot?.overrides[String(sceneIdx)] ?? {};

  const saveOverride = async (sceneIdx: number, patch: Partial<SceneOverride>) => {
    const current = overrideFor(sceneIdx);
    const next: SceneOverride = { ...current, ...patch };
    setBusy(`override-${sceneIdx}`);
    setMessage(null);
    try {
      const result = await api.sceneEdit.setOverride({ projectId, sceneIdx, override: next });
      if (!result.ok) {
        setMessage({ tone: 'error', text: result.error ?? t('build.failed') });
      } else {
        if (result.snapshot) setSnapshot(result.snapshot);
        setMessage({
          tone: 'ok',
          text: result.queued ? t('build.queuedCount', { count: queued.length + 1 }) : t('build.saved'),
        });
        const pending = await api.sceneEdit.queued(projectId);
        setQueued(pending.edits);
      }
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : t('build.failed') });
    } finally {
      setBusy(null);
    }
  };

  const clearOverride = async (sceneIdx: number) => {
    setBusy(`clear-${sceneIdx}`);
    try {
      const result = await api.sceneEdit.clearOverride({ projectId, sceneIdx });
      if (result.snapshot) setSnapshot(result.snapshot);
      const pending = await api.sceneEdit.queued(projectId);
      setQueued(pending.edits);
      setMessage({ tone: 'ok', text: t('build.saved') });
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : t('build.failed') });
    } finally {
      setBusy(null);
    }
  };

  const flush = async () => {
    const result = await api.sceneEdit.flush(projectId);
    if (result.ok) {
      setMessage({ tone: 'ok', text: t('build.flushed', { count: result.applied }) });
      await load();
    }
  };

  if (scenes.length === 0) {
    return (
      <Card>
        <CardTitle>{t('build.title')}</CardTitle>
        <p className="mt-2 text-sm text-text-muted">{t('build.noScenes')}</p>
      </Card>
    );
  }

  const canUndo = history.past.length > 0;
  const canRedo = history.future.length > 0;

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <CardTitle>{t('build.title')}</CardTitle>
          <p className="mt-1 max-w-3xl text-xs text-text-muted">{t('build.lede')}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button data-testid="build-undo" disabled={!canUndo} onClick={undo}>
            {t('build.undo')}
          </Button>
          <Button data-testid="build-redo" disabled={!canRedo} onClick={redo}>
            {t('build.redo')}
          </Button>
        </div>
      </div>

      {lock.locked && (
        <div
          data-testid="build-lock"
          className="mt-2 rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning dark:bg-warning/10 dark:text-warning"
        >
          {lock.paused
            ? t('build.lockPaused', { kind: lock.kind ?? '' })
            : t('build.lockRunning', { kind: lock.kind ?? '' })}
          {queued.length > 0 && (
            <span className="ml-1 font-medium">· {t('build.queuedCount', { count: queued.length })}</span>
          )}
        </div>
      )}

      {!lock.locked && queued.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-primary/10 px-3 py-2 text-xs text-primary dark:bg-primary/10 dark:text-primary">
          <span>{t('build.queuedCount', { count: queued.length })}</span>
          <Button data-testid="build-flush" onClick={() => void flush()}>
            {t('build.flush')}
          </Button>
        </div>
      )}

      {message && (
        <p
          role="status"
          data-testid="build-message"
          className={
            message.tone === 'ok'
              ? 'mt-2 rounded-lg bg-success/10 px-3 py-2 text-xs text-success dark:bg-success/10 dark:text-success'
              : 'mt-2 rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger dark:bg-danger/10 dark:text-danger'
          }
        >
          {message.text}
        </p>
      )}

      <ol className="mt-3 divide-y divide-border dark:divide-border">
        {history.present.map((scene, index) => {
          const override = overrideFor(scene.idx);
          const hasOverride = Boolean(override.image || override.voice || override.durationSec);
          return (
            <li key={scene.idx} data-testid={`build-scene-${scene.idx}`} className="py-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-medium text-text">
                  {t('board.scene', { n: scene.idx + 1 })}
                </span>
                <span className="text-text-muted">{formatDuration(scene.estDurationSec)}</span>
                {hasOverride && (
                  <span
                    data-testid={`build-override-badge-${scene.idx}`}
                    className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary dark:bg-primary/15 dark:text-primary"
                  >
                    {t('build.override')}
                  </span>
                )}
                <span className="flex-1" />
                {hasOverride && (
                  <button
                    type="button"
                    data-testid={`build-clear-override-${scene.idx}`}
                    disabled={busy !== null}
                    onClick={() => void clearOverride(scene.idx)}
                    className="rounded border border-border px-1.5 py-0.5 text-[11px] dark:border-border"
                  >
                    {t('build.reset')}
                  </button>
                )}
              </div>

              <div className="mt-2 grid gap-2">
                <label className="flex flex-col">
                  <span className={LABEL}>{t('board.narration')}</span>
                  <textarea
                    rows={2}
                    data-testid={`build-narration-${scene.idx}`}
                    className={FIELD + ' mt-1 w-full'}
                    value={scene.narration}
                    onChange={(e) => patchScene(index, { narration: e.target.value })}
                  />
                  <PromptTagLinter
                    prompt={scene.narration}
                    projectId={projectId}
                    onRewrite={(next) => patchScene(index, { narration: next })}
                  />
                </label>

                <div className="flex flex-wrap items-end gap-2">
                  <label className="flex flex-col">
                    <span className={LABEL}>{t('build.duration')}</span>
                    <input
                      type="number"
                      min={MIN_SCENE_OVERRIDE_SEC}
                      max={MAX_SCENE_OVERRIDE_SEC}
                      step={0.1}
                      data-testid={`build-duration-${scene.idx}`}
                      className={FIELD + ' mt-1 w-24'}
                      value={override.durationSec ?? ''}
                      placeholder={t('build.durationAuto')}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const value = raw === '' ? null : Number(raw);
                        void saveOverride(scene.idx, {
                          durationSec: value === null || !Number.isFinite(value) ? null : value,
                        });
                      }}
                    />
                  </label>

                  <label className="flex flex-col">
                    <span className={LABEL}>{t('build.imageProvider')}</span>
                    <input
                      type="text"
                      data-testid={`build-image-provider-${scene.idx}`}
                      className={FIELD + ' mt-1 w-28'}
                      value={override.image?.provider ?? ''}
                      onChange={(e) =>
                        void saveOverride(scene.idx, {
                          image: { ...(override.image ?? {}), provider: e.target.value || undefined },
                        })
                      }
                    />
                  </label>

                  <label className="flex flex-col">
                    <span className={LABEL}>{t('build.imageModel')}</span>
                    <input
                      type="text"
                      data-testid={`build-image-model-${scene.idx}`}
                      className={FIELD + ' mt-1 w-40'}
                      value={override.image?.model ?? ''}
                      onChange={(e) =>
                        void saveOverride(scene.idx, {
                          image: { ...(override.image ?? {}), model: e.target.value || undefined },
                        })
                      }
                    />
                  </label>

                  <label className="flex flex-col">
                    <span className={LABEL}>{t('build.voiceProvider')}</span>
                    <input
                      type="text"
                      data-testid={`build-voice-provider-${scene.idx}`}
                      className={FIELD + ' mt-1 w-28'}
                      value={override.voice?.provider ?? ''}
                      onChange={(e) =>
                        void saveOverride(scene.idx, {
                          voice: {
                            provider: e.target.value,
                            voice: override.voice?.voice ?? '',
                            speed: override.voice?.speed,
                          },
                        })
                      }
                    />
                  </label>

                  <label className="flex flex-col">
                    <span className={LABEL}>{t('build.voiceId')}</span>
                    <input
                      type="text"
                      data-testid={`build-voice-id-${scene.idx}`}
                      className={FIELD + ' mt-1 w-40'}
                      value={override.voice?.voice ?? ''}
                      onChange={(e) =>
                        void saveOverride(scene.idx, {
                          voice: {
                            provider: override.voice?.provider ?? '',
                            voice: e.target.value,
                            speed: override.voice?.speed,
                          },
                        })
                      }
                    />
                  </label>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

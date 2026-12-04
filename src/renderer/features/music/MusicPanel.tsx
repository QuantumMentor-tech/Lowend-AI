// Music tab: one bed per chapter, effects where the script names a sound, and a
// plan that the build places exactly. The panel never invents a file: what it
// shows is what the library resolved, warnings included.
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  MUSIC_MOODS,
  type LibraryTrack,
  type MusicMood,
  type MusicPlan,
  type MusicPlanView,
  type MusicSettings,
} from '../../../shared/music';
import type { Scene } from '../../../core/script';
import { DEFAULT_MUSIC_SETTINGS } from '../../../core/music/service';
import { formatDuration, t } from '../../i18n';
import { getApi } from '../../lib/bridge';
import Button from '../../components/Button';
import { Card, CardTitle } from '../../components/Page';

const FIELD =
  'rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';
const LABEL = 'flex items-center gap-2 text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500';
const SECTION = 'mt-4 border-t border-slate-200 pt-4 dark:border-slate-800';

export interface MusicPanelProps {
  projectId: string;
  scenes: Scene[];
  /** True while a build holds the project: the plan saves but applies next build. */
  locked: boolean;
}

function toInput(scenes: Scene[]) {
  return scenes.map((scene) => ({
    idx: scene.idx,
    chapter: scene.chapter,
    narration: scene.narration,
    dialogue: scene.dialogue.map((line) => ({ speaker: line.speaker, text: line.text })),
    durationSec: scene.estDurationSec,
  }));
}

export default function MusicPanel({ projectId, scenes, locked }: MusicPanelProps) {
  const api = getApi();
  const [settings, setSettings] = useState<MusicSettings>(DEFAULT_MUSIC_SETTINGS);
  const [view, setView] = useState<MusicPlanView | null>(null);
  const [overrides, setOverrides] = useState<Record<number, string | null>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const sceneInput = useMemo(() => toInput(scenes), [scenes]);
  const totalSec = useMemo(() => scenes.reduce((sum, scene) => sum + scene.estDurationSec, 0), [scenes]);

  // Load a saved plan first, so reopening the tab shows what the build will use.
  useEffect(() => {
    let mounted = true;
    api.music
      .state(projectId)
      .then((saved) => {
        if (!mounted || !saved) return;
        setSettings(saved.plan.settings);
        setView(saved);
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, [api, projectId]);

  const plan = useCallback(async () => {
    setBusy('plan');
    setMessage(null);
    try {
      const next = await api.music.plan({ projectId, settings, scenes: sceneInput, overrides });
      setView(next);
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : t('music.failed') });
    } finally {
      setBusy(null);
    }
  }, [api, projectId, settings, sceneInput, overrides]);

  const save = async () => {
    if (!view) return;
    setBusy('save');
    setMessage(null);
    const result = await api.music.save(view.plan);
    setBusy(null);
    setMessage(
      result.ok ? { tone: 'ok', text: t('music.saved') } : { tone: 'error', text: result.error ?? t('music.failed') },
    );
  };

  const clear = async () => {
    setBusy('clear');
    const result = await api.music.clear(projectId);
    setBusy(null);
    if (result.ok) {
      setView(null);
      setMessage({ tone: 'ok', text: t('music.cleared') });
    }
  };

  const patch = (next: Partial<MusicSettings>) => setSettings((prev) => ({ ...prev, ...next }));

  const tracks: LibraryTrack[] = view?.library.tracks ?? [];
  const musicTracks = tracks.filter((track) => track.kind === 'music');

  if (scenes.length === 0) {
    return (
      <Card>
        <CardTitle>{t('music.title')}</CardTitle>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{t('music.noChapters')}</p>
      </Card>
    );
  }

  return (
    <div className="grid gap-4">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle>{t('music.title')}</CardTitle>
            <p className="mt-1 max-w-3xl text-xs text-slate-500 dark:text-slate-400">{t('music.lede')}</p>
          </div>
          {view && (
            <span
              data-testid="music-estimate"
              className="rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[11px] text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
            >
              {view.estimate.available && view.estimate.amount > 0
                ? view.estimate.high && view.estimate.high > view.estimate.amount
                  ? `≈ ${(view.estimate.low ?? view.estimate.amount).toFixed(3)}–${view.estimate.high.toFixed(3)}`
                  : t('music.estimate', { amount: view.estimate.amount.toFixed(3) })
                : t('music.estimateFree')}
            </span>
          )}
        </div>

        {locked && (
          <p
            data-testid="music-locked"
            className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300"
          >
            {t('build.lockRunning', { kind: 'build' })}
          </p>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className={LABEL}>
            <input
              type="checkbox"
              data-testid="music-enabled"
              checked={settings.musicEnabled}
              onChange={(e) => patch({ musicEnabled: e.target.checked })}
            />
            {t('music.enable')}
          </label>

          <div
            className="inline-flex rounded-lg border border-slate-300 p-1 dark:border-slate-700"
            role="group"
            aria-label={t('music.source')}
          >
            {(['library', 'cloud'] as const).map((source) => (
              <button
                key={source}
                type="button"
                data-testid={`music-source-${source}`}
                aria-pressed={settings.source === source}
                onClick={() => patch({ source })}
                className={
                  settings.source === source
                    ? 'rounded-md bg-indigo-500 px-2.5 py-1 text-xs font-medium text-white'
                    : 'rounded-md px-2.5 py-1 text-xs text-slate-600 dark:text-slate-300'
                }
              >
                {t(`music.source.${source}`)}
              </button>
            ))}
          </div>

          <label className={LABEL}>
            {t('music.mood')}
            <select
              data-testid="music-mood"
              className={FIELD}
              value={settings.mood}
              onChange={(e) => patch({ mood: e.target.value as MusicMood | 'auto' })}
            >
              <option value="auto">{t('music.mood.auto')}</option>
              {MUSIC_MOODS.map((mood) => (
                <option key={mood} value={mood}>
                  {t(`music.mood.${mood}`)}
                </option>
              ))}
            </select>
          </label>

          <label className={LABEL}>
            {t('music.gain')}
            <input
              type="number"
              min={-40}
              max={0}
              step={1}
              data-testid="music-gain"
              className={FIELD + ' w-16'}
              value={settings.gainDb}
              onChange={(e) => patch({ gainDb: Number(e.target.value) || 0 })}
            />
          </label>

          <label className={LABEL}>
            {t('music.fade')}
            <input
              type="number"
              min={0}
              max={5}
              step={0.1}
              data-testid="music-fade"
              className={FIELD + ' w-16'}
              value={settings.fadeSec}
              onChange={(e) => patch({ fadeSec: Number(e.target.value) || 0 })}
            />
          </label>

          <label className={LABEL}>
            <input
              type="checkbox"
              data-testid="music-sfx"
              checked={settings.sfxEnabled}
              onChange={(e) => patch({ sfxEnabled: e.target.checked })}
            />
            {t('music.sfx')}
          </label>

          <span className="flex-1" />

          <Button data-testid="music-plan" disabled={busy !== null} onClick={() => void plan()}>
            {busy === 'plan' ? t('music.planning') : t('music.plan')}
          </Button>
          <Button
            variant="primary"
            data-testid="music-save"
            disabled={busy !== null || !view}
            onClick={() => void save()}
          >
            {t('music.save')}
          </Button>
        </div>

        {settings.source === 'cloud' && view && !view.cloudReady && (
          <p
            data-testid="music-cloud-missing"
            className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300"
          >
            {t('music.cloudMissing')}
          </p>
        )}

        {message && (
          <p
            role="status"
            data-testid="music-message"
            className={
              message.tone === 'ok'
                ? 'mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
                : 'mt-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-500/10 dark:text-rose-300'
            }
          >
            {message.text}
          </p>
        )}

        {view && view.estimate.note && (
          <p className="mt-2 text-[11px] text-slate-400 dark:text-slate-500" data-testid="music-note">
            {view.estimate.note}
          </p>
        )}
      </Card>

      <Card>
        <CardTitle>{t('music.chapters')}</CardTitle>
        {!view ? (
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{t('music.noPlan')}</p>
        ) : view.plan.chapters.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{t('music.noChapters')}</p>
        ) : (
          <ol className="mt-2 divide-y divide-slate-100 text-xs dark:divide-slate-800">
            {view.plan.chapters.map((chapter, index) => (
              <li key={`${chapter.sceneIdx}-${index}`} data-testid={`music-chapter-${index}`} className="py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-medium text-slate-700 dark:text-slate-200">
                    {chapter.chapter || t('board.scene', { n: chapter.sceneIdx + 1 })}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                    {t(`music.mood.${chapter.mood}`)}
                  </span>
                  <select
                    data-testid={`music-track-${index}`}
                    className={FIELD}
                    value={chapter.trackId ?? ''}
                    onChange={(e) => setOverrides((prev) => ({ ...prev, [index]: e.target.value || null }))}
                  >
                    <option value="">{t('music.noTrack')}</option>
                    {musicTracks.map((track) => (
                      <option key={track.id} value={track.id}>
                        {track.title}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">{chapter.reason}</p>
              </li>
            ))}
          </ol>
        )}
      </Card>

      {view && (
        <Card>
          <CardTitle>{t('music.sfxTitle')}</CardTitle>
          {view.plan.sfx.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{t('music.sfxNone')}</p>
          ) : (
            <ul className="mt-2 divide-y divide-slate-100 text-xs dark:divide-slate-800">
              {view.plan.sfx.map((placement, index) => (
                <li key={`${placement.sceneIdx}-${index}`} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="w-16 text-slate-400 dark:text-slate-500">
                    {t('board.scene', { n: placement.sceneIdx + 1 })}
                  </span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                    {placement.trigger}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-slate-600 dark:text-slate-300">{placement.title}</span>
                </li>
              ))}
            </ul>
          )}

          {view.plan.warnings.length > 0 && (
            <ul
              data-testid="music-warnings"
              className="mt-3 list-disc pl-5 text-[11px] text-amber-700 dark:text-amber-300"
            >
              {view.plan.warnings.map((warning, index) => (
                <li key={index}>{warning}</li>
              ))}
            </ul>
          )}

          <div className={SECTION}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={LABEL}>{t('music.library')}</span>
              <Button data-testid="music-clear" disabled={busy !== null} onClick={() => void clear()}>
                {t('music.clear')}
              </Button>
            </div>
            {tracks.length === 0 ? (
              <div className="mt-2">
                <p className="text-sm text-slate-500 dark:text-slate-400">{t('music.libraryEmpty')}</p>
                <p className="mt-1 text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
                  {t('music.roots')}
                </p>
                <ul className="mt-1 grid gap-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {view.library.roots.map((root) => (
                    <li key={root} className="break-all">
                      {root}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                {t('music.chapters')}: {musicTracks.length} · {formatDuration(totalSec)}
              </p>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}

export type { MusicPlan };

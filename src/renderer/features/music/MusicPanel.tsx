// Music tab: one bed per chapter, effects where the script names a sound, and a
// plan that the build places exactly. The panel never invents a file: what it
// shows is what the library resolved, warnings included.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MUSIC_MOODS,
  type LibraryTrack,
  type MusicChapterPlan,
  type MusicMood,
  type MusicPlan,
  type MusicPlanView,
  type MusicSettings,
  type SfxPlacement,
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
  const [chapterEdits, setChapterEdits] = useState<Record<number, Partial<MusicChapterPlan>>>({});
  const [sfxEdits, setSfxEdits] = useState<Record<number, Partial<SfxPlacement>>>({});
  const [previewing, setPreviewing] = useState(false);
  const [licenceNote, setLicenceNote] = useState('');
  const previewRef = useRef<HTMLAudioElement | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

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
    const merged = {
      ...view.plan,
      settings: { ...view.plan.settings, ...settings },
      chapters: view.plan.chapters.map((chapter, index) => ({ ...chapter, ...chapterEdits[index] })),
      sfx: view.plan.sfx.map((placement, index) => ({ ...placement, ...sfxEdits[index] })),
    };
    const result = await api.music.save(merged);
    setBusy(null);
    if (result.ok) setView((prev) => (prev ? { ...prev, plan: merged } : prev));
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

  const autoPick = async () => {
    setOverrides({});
    setChapterEdits({});
    setBusy('auto');
    const next = await api.music.plan({ projectId, settings: { ...settings, mood: 'auto' }, scenes: sceneInput, overrides: {} });
    setView(next);
    setBusy(null);
  };

  const preview = async (index: number) => {
    const chapter = view?.plan.chapters[index];
    const track = musicTracks.find((entry) => entry.id === chapter?.trackId);
    if (!track?.path) {
      setMessage({ tone: 'error', text: t('music.previewNoTrack') });
      return;
    }
    previewRef.current?.pause();
    previewRef.current = null;
    setBusy('preview');
    setMessage(null);
    try {
      const mix = await api.music.previewMix({ projectId, seconds: 30 });
      if (!mix.ok || !mix.audioDataUrl) {
        setMessage({ tone: 'error', text: mix.error ?? t('music.previewFailed') });
        return;
      }
      const audio = new Audio(mix.audioDataUrl);
      previewRef.current = audio;
      setPreviewing(true);
      audio.addEventListener('ended', () => setPreviewing(false), { once: true });
      audio.addEventListener('error', () => setPreviewing(false), { once: true });
      void audio.play().catch(() => setPreviewing(false));
      setMessage({ tone: 'ok', text: t('music.previewPlaying', { seconds: Math.round(mix.durationSec) }) });
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : t('music.previewFailed') });
    } finally {
      setBusy(null);
    }
  };

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy('import');
    setMessage(null);
    try {
      const result = await api.music.importFile({ projectId, kind: 'music', licenceNote });
      if (!result.ok) {
        setMessage({ tone: 'error', text: result.error ?? t('music.importFailed') });
        return;
      }
      const library = await api.music.library();
      setView((prev) => (prev ? { ...prev, library } : prev));
      setMessage({ tone: 'ok', text: t('music.imported', { title: result.title ?? file.name }) });
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : t('music.importFailed') });
    } finally {
      setBusy(null);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const exportAttribution = () => {
    if (!view) return;
    const used = new Map<string, LibraryTrack>();
    for (const chapter of view.plan.chapters) {
      const track = musicTracks.find((entry) => entry.id === chapter.trackId);
      if (track) used.set(track.id, track);
    }
    const effects = tracks.filter((track) => track.kind === 'sfx' && view.plan.sfx.some((placement) => placement.trackId === track.id));
    for (const effect of effects) used.set(effect.id, effect);
    const text = [...used.values()]
      .map((track) => track.license?.attribution || `${track.title} — ${track.license?.name ?? 'licence not recorded'} ${track.license?.url ?? ''}`)
      .join('\n');
    const blob = new Blob([text || 'No third-party music or effects used.'], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'music-attribution.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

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
            {(['my_files', 'library', 'local_ai', 'cloud'] as const).map((source) => (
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
          <Button data-testid="music-auto-pick" disabled={busy !== null} onClick={() => void autoPick()}>{t('music.autoPick')}</Button>
          <Button data-testid="music-generate" disabled={busy !== null || (settings.source !== 'cloud' && settings.source !== 'local_ai')} onClick={() => void plan()}>{t('music.generate')}</Button>
          <input ref={fileInput} type="file" accept="audio/mpeg,audio/wav,.mp3,.wav" className="hidden" onChange={(e) => void importFile(e.target.files?.[0])} />
          <Button variant="ghost" disabled={busy !== null} onClick={() => fileInput.current?.click()}>{t('music.import')}</Button>
          <Button
            variant="ghost"
            data-testid="music-preview30"
            disabled={!view || busy !== null}
            onClick={() => void preview(0)}
          >
            {busy === 'preview' ? t('music.previewRendering') : previewing ? t('music.previewPlayingShort') : t('music.preview30')}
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
        <CardTitle>{t('music.globalVolume')}</CardTitle>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <label className={LABEL}>{t('music.globalVolume')}
            <input type="range" min={0} max={100} value={Math.max(0, Math.min(100, 100 + settings.gainDb))} onChange={(e) => patch({ gainDb: Number(e.target.value) - 100 })} />
          </label>
          <label className={LABEL}>{t('music.loudness')}
            <input type="number" min={-30} max={-5} step={0.5} className={FIELD + ' w-20'} value={settings.loudnessTargetLufs ?? -14} onChange={(e) => patch({ loudnessTargetLufs: Number(e.target.value) })} />
          </label>
          <label className={LABEL}>{t('music.licenceNote')}
            <input className={FIELD} value={licenceNote} onChange={(e) => setLicenceNote(e.target.value)} placeholder="Optional attribution note" />
          </label>
        </div>
        {previewing && (
          <div className="mt-2 flex h-4 items-end gap-0.5" data-testid="music-levels">
            {[30, 55, 40, 70, 25, 45].map((height, index) => (
              <span key={index} className="w-1 animate-pulse rounded-sm bg-emerald-500" style={{ height: `${height}%` }} />
            ))}
          </div>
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
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] uppercase text-slate-400">{t('music.mood')}</span>
                  {MUSIC_MOODS.map((mood) => (
                    <button key={mood} type="button" data-testid={`music-mood-chip-${index}-${mood}`} aria-pressed={(chapterEdits[index]?.mood ?? chapter.mood) === mood} onClick={() => setChapterEdits((prev) => ({ ...prev, [index]: { ...prev[index], mood } }))} className={`rounded-full border px-1.5 py-0.5 text-[10px] ${(chapterEdits[index]?.mood ?? chapter.mood) === mood ? 'border-indigo-400 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300' : 'border-slate-200 text-slate-500 dark:border-slate-700'}`}>{t(`music.mood.${mood}`)}</button>
                  ))}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                  <select className={FIELD} value={chapterEdits[index]?.source ?? chapter.source ?? (settings.source === 'my_files' ? 'my_files' : settings.source)} onChange={(e) => setChapterEdits((prev) => ({ ...prev, [index]: { ...prev[index], source: e.target.value as MusicChapterPlan['source'] } }))}>
                    {(['my_files', 'library', 'local_ai', 'cloud'] as const).map((source) => <option key={source} value={source}>{t(`music.source.${source}`)}</option>)}
                  </select>
                  <Button variant="ghost" className="px-2 py-1 text-[11px]" data-testid={`music-preview-${index}`} disabled={busy !== null} onClick={() => void preview(index)}>{t('music.preview30')}</Button>
                  <label className={LABEL}>{t('music.gain')}<input type="number" min={-40} max={0} className={FIELD + ' w-16'} value={chapterEdits[index]?.volumeDb ?? chapter.volumeDb ?? settings.gainDb} onChange={(e) => setChapterEdits((prev) => ({ ...prev, [index]: { ...prev[index], volumeDb: Number(e.target.value) } }))} /></label>
                  <label className={LABEL}>{t('music.fadeIn')}<input type="number" min={0} max={5} step={0.1} className={FIELD + ' w-14'} value={chapterEdits[index]?.fadeInSec ?? chapter.fadeInSec ?? settings.fadeSec} onChange={(e) => setChapterEdits((prev) => ({ ...prev, [index]: { ...prev[index], fadeInSec: Number(e.target.value) } }))} /></label>
                  <label className={LABEL}>{t('music.fadeOut')}<input type="number" min={0} max={5} step={0.1} className={FIELD + ' w-14'} value={chapterEdits[index]?.fadeOutSec ?? chapter.fadeOutSec ?? settings.fadeOutSec ?? settings.fadeSec} onChange={(e) => setChapterEdits((prev) => ({ ...prev, [index]: { ...prev[index], fadeOutSec: Number(e.target.value) } }))} /></label>
                  <select className={FIELD} value={chapterEdits[index]?.loopMode ?? chapter.loopMode ?? settings.loopMode ?? 'loop'} onChange={(e) => setChapterEdits((prev) => ({ ...prev, [index]: { ...prev[index], loopMode: e.target.value as 'loop' | 'trim' } }))}><option value="loop">Loop</option><option value="trim">Trim</option></select>
                  <label className={LABEL}><input type="checkbox" checked={chapterEdits[index]?.duckUnderVoice ?? chapter.duckUnderVoice ?? settings.duckUnderVoice ?? true} onChange={(e) => setChapterEdits((prev) => ({ ...prev, [index]: { ...prev[index], duckUnderVoice: e.target.checked } }))} />{t('music.duck')}</label>
                  <input type="range" min={0} max={100} value={chapterEdits[index]?.duckStrength ?? chapter.duckStrength ?? settings.duckStrength ?? 50} onChange={(e) => setChapterEdits((prev) => ({ ...prev, [index]: { ...prev[index], duckStrength: Number(e.target.value) } }))} aria-label={t('music.duckStrength')} />
                </div>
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
                  <label className={LABEL}><input type="checkbox" data-testid={`music-sfx-enabled-${index}`} checked={sfxEdits[index]?.enabled ?? placement.enabled ?? true} onChange={(e) => setSfxEdits((prev) => ({ ...prev, [index]: { ...prev[index], enabled: e.target.checked } }))} />{t('music.sfxToggle')}</label>
                  <input type="number" min={-40} max={0} className={FIELD + ' w-14'} value={sfxEdits[index]?.gainDb ?? placement.gainDb ?? settings.sfxGainDb} onChange={(e) => setSfxEdits((prev) => ({ ...prev, [index]: { ...prev[index], gainDb: Number(e.target.value) } }))} aria-label={t('music.sfxGain')} />
                  <input type="number" min={0} max={30} step={0.1} className={FIELD + ' w-14'} value={sfxEdits[index]?.offsetSec ?? placement.offsetSec ?? 0} onChange={(e) => setSfxEdits((prev) => ({ ...prev, [index]: { ...prev[index], offsetSec: Number(e.target.value) } }))} aria-label={t('music.sfxOffset')} />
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

      {view && (
        <Card>
          <div className="flex items-center justify-between">
            <CardTitle>{t('music.licences')}</CardTitle>
            <Button data-testid="music-export-attribution" onClick={exportAttribution}>{t('music.exportAttribution')}</Button>
          </div>
          <ul className="mt-2 space-y-1 text-xs text-slate-500 dark:text-slate-400">
            {tracks
              .filter((track) => view.plan.chapters.some((chapter) => chapter.trackId === track.id) || view.plan.sfx.some((placement) => placement.trackId === track.id))
              .map((track) => (
                <li key={track.id} data-testid={`music-licence-${track.id}`}>
                  <span className="font-medium text-slate-700 dark:text-slate-200">{track.title}</span>
                  {' · '}{track.license?.name ?? 'Licence not recorded'}{' · '}{track.sourceUrl ?? track.file}
                </li>
              ))}
            {tracks.length === 0 && <li>No library files found.</li>}
          </ul>
        </Card>
      )}
    </div>
  );
}

export type { MusicPlan };







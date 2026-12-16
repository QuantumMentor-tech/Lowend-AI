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
import { Card, CardTitle, DetailsSection } from '../../components/Page';

const FIELD =
  'rounded-lg border border-border bg-white px-2 py-1 text-xs dark:border-border dark:bg-surface dark:text-text';
const LABEL = 'flex items-center gap-2 text-[11px] uppercase tracking-wide text-text-muted';
const STACKED_LABEL = 'grid gap-2 text-[11px] uppercase tracking-wide text-text-muted';
const SECTION = 'mt-4 border-t border-border pt-4 dark:border-border';

export interface MusicPanelProps {
  projectId: string;
  scenes: Scene[];
  /** True while a build holds the project: the plan saves but applies next build. */
  locked: boolean;
  onSavedChange?(configured: boolean): void;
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

export default function MusicPanel({ projectId, scenes, locked, onSavedChange }: MusicPanelProps) {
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

  const sceneInput = useMemo(() => toInput(scenes), [scenes]);
  const totalSec = useMemo(() => scenes.reduce((sum, scene) => sum + scene.estDurationSec, 0), [scenes]);

  // Load a saved plan first, so reopening the tab shows what the build will use.
  useEffect(() => {
    let mounted = true;
    api.music
      .state(projectId)
      .then((saved) => {
        if (!mounted) return;
        setOverrides({});
        setChapterEdits({});
        setSfxEdits({});
        if (!saved) { setView(null); return; }
        setSettings(saved.plan.settings);
        setOverrides(Object.fromEntries(saved.plan.chapters.map((chapter, index) => [index, chapter.trackId])));
        setView(saved);
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
      previewRef.current?.pause();
    };
  }, [api, projectId]);

  const plan = useCallback(async (generateAudio = false, nextSettings = settings, choices = overrides) => {
    setBusy('plan');
    setMessage(null);
    try {
      const next = await api.music.plan({ projectId, settings: nextSettings, scenes: sceneInput, overrides: choices, generateAudio });
      setView(next);
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : t('music.failed') });
    } finally {
      setBusy(null);
    }
  }, [api, projectId, settings, sceneInput, overrides]);

  function chapterSelection(chapter: MusicChapterPlan, index: number) {
    const source = chapterEdits[index]?.source ?? chapter.source ?? settings.source;
    const picked = overrides[index] === undefined ? chapter.trackId : overrides[index];
    const trackId = source === 'local_ai' || (source === 'my_files' && !picked?.startsWith('local/')) ? null : picked;
    return { source, trackId };
  }

  const draft = (): MusicPlan | null => view ? {
      ...view.plan,
      settings: { ...view.plan.settings, ...settings },
      chapters: view.plan.chapters.map((chapter, index) => {
        const { source, trackId } = chapterSelection(chapter, index);
        const track = view.library.tracks.find((entry) => entry.id === trackId);
        return { ...chapter, ...chapterEdits[index], source, trackId,
          title: track?.title ?? (trackId ? chapter.title : t('music.noTrack')) };
      }),
      sfx: view.plan.sfx.map((placement, index) => ({ ...placement, ...sfxEdits[index] })),
    } : null;

  const save = async () => {
    const merged = draft();
    if (!merged) return;
    setBusy('save');
    setMessage(null);
    const result = await api.music.save(merged);
    setBusy(null);
    if (result.ok) {
      setView((prev) => (prev ? { ...prev, plan: merged } : prev));
      const available = new Set(view?.library.tracks.filter((track) => track.available).map((track) => track.id));
      onSavedChange?.((merged.settings.musicEnabled && merged.chapters.some((chapter) => chapter.trackId && available.has(chapter.trackId))) ||
        (merged.settings.sfxEnabled && merged.sfx.some((effect) => effect.enabled !== false && effect.trackId && available.has(effect.trackId))));
    }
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
      setOverrides({});
      setChapterEdits({});
      setSfxEdits({});
      onSavedChange?.(false);
      setMessage({ tone: 'ok', text: t('music.cleared') });
    }
  };

  const patch = (next: Partial<MusicSettings>) => {
    const updated = { ...settings, ...next };
    setSettings(updated);
    if (next.source !== undefined && next.source !== settings.source) {
      setOverrides({});
      setChapterEdits((previous) => Object.fromEntries(Object.entries(previous).map(([index, edits]) =>
        [index, { ...edits, source: undefined }])));
      void plan(false, updated, {});
    }
  };

  const autoPick = async () => {
    setOverrides({});
    setChapterEdits({});
    const automatic = { ...settings, mood: 'auto' } as const;
    setSettings(automatic);
    await plan(false, automatic, {});
  };

  const preview = async (index: number) => {
    const current = draft();
    const chapters = index < 0 ? current?.chapters : current ? [current.chapters[index]] : [];
    if (!current || !(chapters?.some((chapter) => chapter?.trackId) || current.sfx.some((effect) => effect.trackId))) {
      setMessage({ tone: 'error', text: t('music.previewNoTrack') });
      return;
    }
    previewRef.current?.pause();
    previewRef.current = null;
    setBusy('preview');
    setMessage(null);
    try {
      const mix = await api.music.previewMix({ projectId, seconds: 30, plan: current, scenes: sceneInput,
        chapterIndex: index >= 0 ? index : undefined });
      if (!mix.ok || !mix.audioDataUrl) {
        setMessage({ tone: 'error', text: mix.error ?? t('music.previewFailed') });
        return;
      }
      const audio = new Audio(mix.audioDataUrl);
      previewRef.current = audio;
      setPreviewing(true);
      audio.addEventListener('ended', () => setPreviewing(false), { once: true });
      audio.addEventListener('error', () => setPreviewing(false), { once: true });
      await audio.play();
      setMessage({ tone: 'ok', text: t('music.previewPlaying', { seconds: Math.round(mix.durationSec) }) });
    } catch (err) {
      setPreviewing(false);
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : t('music.previewFailed') });
    } finally {
      setBusy(null);
    }
  };

  const importFile = async () => {
    setBusy('import');
    setMessage(null);
    try {
      const result = await api.music.importFile({ projectId, kind: 'music', licenceNote });
      if (!result.ok) {
        setMessage({ tone: 'error', text: result.error ?? t('music.importFailed') });
        return;
      }
      if (view) {
        const library = await api.music.library();
        setView({ ...view, library });
      } else {
        await plan();
      }
      setMessage({ tone: 'ok', text: t('music.imported', { title: result.title ?? 'Audio file' }) });
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : t('music.importFailed') });
    } finally {
      setBusy(null);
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
        <p className="mt-2 text-sm text-text-muted">{t('music.noChapters')}</p>
      </Card>
    );
  }

  return (
    <div className="studio-mix">
      <Card className="studio-span">
        <div className="studio-section-header flex items-center justify-between gap-3">
          <CardTitle>Mix overview</CardTitle>
          <span className="text-caption text-text-muted">{scenes.length} {scenes.length === 1 ? 'scene' : 'scenes'}</span>
        </div>
        {[
          { label: 'Narration', count: scenes.length, active: scenes.length > 0, unit: 'scenes' },
          { label: 'Music', count: view?.plan.chapters.length ?? 0, active: settings.musicEnabled, unit: 'chapters' },
          { label: 'Sound effects', count: view?.plan.sfx.length ?? 0, active: settings.sfxEnabled, unit: 'cues' },
        ].map((track) => (
          <div className="studio-track" key={track.label}>
            <span className="text-caption font-medium">{track.label}</span>
            <div className="studio-track-bar" data-muted={!track.active} aria-hidden="true">
              <span style={{ width: `${Math.min(100, track.count / Math.max(1, scenes.length) * 100)}%` }} />
            </div>
            <span className="text-caption text-text-muted">{track.active ? `${track.count} ${track.unit}` : 'Off'}</span>
          </div>
        ))}
      </Card>
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle>{t('music.title')}</CardTitle>
            <p className="mt-1 max-w-3xl text-xs text-text-muted">{t('music.lede')}</p>
          </div>
          {view && (
            <span
              data-testid="music-estimate"
              className="rounded-full bg-success/10 px-2 py-0.5 font-mono text-[11px] text-success dark:bg-success/10 dark:text-success"
            >
              {!view.estimate.available ? t('music.estimateUnavailable')
                : view.estimate.amount > 0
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
            className="mt-2 rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning dark:bg-warning/10 dark:text-warning"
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
            className="inline-flex rounded-lg border border-border p-1 dark:border-border"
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
                    ? 'rounded-md bg-primary/100 px-2.5 py-1 text-xs font-medium text-white'
                    : 'rounded-md px-2.5 py-1 text-xs text-text-muted'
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

          {settings.sfxEnabled && (view || settings.source === 'cloud') && (
            <label className={LABEL}>Effects source
              <select className={FIELD} value={settings.sfxSource} onChange={(event) => patch({ sfxSource: event.target.value === 'cloud' ? 'cloud' : 'library' })}>
                <option value="library">Local library</option>
                <option value="cloud">Cloud</option>
              </select>
            </label>
          )}

          <span className="flex-1" />

          <Button data-testid="music-plan" disabled={busy !== null} onClick={() => void plan()}>
            {busy === 'plan' ? t('music.planning') : t('music.plan')}
          </Button>
          <Button data-testid="music-auto-pick" disabled={busy !== null} onClick={() => void autoPick()}>{t('music.autoPick')}</Button>
          <Button data-testid="music-generate"
            disabled={busy !== null || !view?.estimate.available || (settings.source !== 'cloud' && (!settings.sfxEnabled || settings.sfxSource !== 'cloud')) || view.plan.settings.source !== settings.source || view.plan.settings.sfxSource !== settings.sfxSource}
            onClick={() => void plan(true)}>{settings.source === 'cloud' || settings.sfxSource === 'cloud' ? 'Generate audio (uses credits)' : t('music.generate')}</Button>
          <Button variant="ghost" disabled={busy !== null} onClick={() => void importFile()}>{t('music.import')}</Button>
          <Button
            variant="ghost"
            data-testid="music-preview30"
            disabled={!view || busy !== null}
            onClick={() => void preview(-1)}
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
            className="mt-2 rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning dark:bg-warning/10 dark:text-warning"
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
                ? 'mt-2 rounded-lg bg-success/10 px-3 py-2 text-xs text-success dark:bg-success/10 dark:text-success'
                : 'mt-2 rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger dark:bg-danger/10 dark:text-danger'
            }
          >
            {message.text}
          </p>
        )}

        {view && view.estimate.note && (
          <p className="mt-2 text-[11px] text-text-muted" data-testid="music-note">
            {view.estimate.note}
          </p>
        )}
      </Card>

      <Card>
        <CardTitle>{t('music.globalVolume')}</CardTitle>
        <div className="mt-3 grid gap-3">
          <label className={STACKED_LABEL}>{t('music.globalVolume')}
            <input className="w-full accent-primary" type="range" min={0} max={100} value={Math.max(0, Math.min(100, 100 + settings.gainDb))} onChange={(e) => patch({ gainDb: Number(e.target.value) - 100 })} />
          </label>
          <DetailsSection label={t('music.mixDetails')} testId="music-mix-settings">
            <label className={LABEL}>{t('music.loudness')}
              <input type="number" min={-30} max={-5} step={0.5} className={FIELD + ' w-20'} value={settings.loudnessTargetLufs ?? -14} onChange={(e) => patch({ loudnessTargetLufs: Number(e.target.value) })} />
            </label>
          </DetailsSection>
          <label className={STACKED_LABEL}>{t('music.licenceNote')}
            <input className={`${FIELD} min-w-0 w-full`} value={licenceNote} onChange={(e) => setLicenceNote(e.target.value)} placeholder="Optional attribution note" />
          </label>
        </div>
        {previewing && (
          <div className="mt-2 flex h-4 items-end gap-0.5" data-testid="music-levels">
            {[30, 55, 40, 70, 25, 45].map((height, index) => (
              <span key={index} className="w-1 animate-pulse rounded-sm bg-success/100" style={{ height: `${height}%` }} />
            ))}
          </div>
        )}
      </Card>

      <Card className="studio-span">
        <CardTitle>{t('music.chapters')}</CardTitle>
        {!view ? (
          <p className="mt-2 text-sm text-text-muted">{t('music.noPlan')}</p>
        ) : view.plan.chapters.length === 0 ? (
          <p className="mt-2 text-sm text-text-muted">{t('music.noChapters')}</p>
        ) : (
          <ol className="mt-2 divide-y divide-border text-xs dark:divide-border">
            {view.plan.chapters.map((chapter, index) => (
              <li key={`${chapter.sceneIdx}-${index}`} data-testid={`music-chapter-${index}`} className="py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-medium text-text">
                    {chapter.chapter || t('board.scene', { n: chapter.sceneIdx + 1 })}
                  </span>
                  <span className="rounded-full bg-surface-raised px-2 py-0.5 text-[11px] text-text-muted dark:bg-surface-raised dark:text-text-muted">
                    {t(`music.mood.${chapter.mood}`)}
                  </span>
                  <select
                    data-testid={`music-track-${index}`}
                    className={FIELD}
                    aria-label={`Music track for ${chapter.chapter}`}
                    value={chapterSelection(chapter, index).trackId ?? ''}
                    disabled={chapterSelection(chapter, index).source === 'local_ai'}
                    onChange={(e) => setOverrides((prev) => ({ ...prev, [index]: e.target.value || null }))}
                  >
                    <option value="">{t('music.noTrack')}</option>
                    {musicTracks.filter((track) => track.available &&
                      (chapterSelection(chapter, index).source !== 'my_files' || track.id.startsWith('local/'))).map((track) => (
                      <option key={track.id} value={track.id}>
                        {track.title}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="mt-1 text-[11px] text-text-muted">
                  {chapterSelection(chapter, index).source === 'local_ai' ? 'Local AI music generation is unavailable.' : chapter.reason}
                </p>
                <Button variant="ghost" className="mt-1 px-2 py-1 text-[11px]" data-testid={`music-preview-${index}`} disabled={busy !== null} onClick={() => void preview(index)}>{t('music.preview30')}</Button>
                <DetailsSection label={t('music.chapterDetails')} className="mt-2" testId={`music-chapter-settings-${index}`}>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] uppercase text-text-muted">{t('music.mood')}</span>
                  {MUSIC_MOODS.map((mood) => (
                    <button key={mood} type="button" data-testid={`music-mood-chip-${index}-${mood}`} aria-pressed={(chapterEdits[index]?.mood ?? chapter.mood) === mood} onClick={() => setChapterEdits((prev) => ({ ...prev, [index]: { ...prev[index], mood } }))} className={`rounded-full border px-1.5 py-0.5 text-[10px] ${(chapterEdits[index]?.mood ?? chapter.mood) === mood ? 'border-primary bg-primary/10 text-primary dark:bg-primary/10 dark:text-primary' : 'border-border text-text-muted dark:border-border'}`}>{t(`music.mood.${mood}`)}</button>
                  ))}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                  <select className={FIELD} aria-label={`Music source for ${chapter.chapter}`} value={chapterSelection(chapter, index).source} onChange={(e) => setChapterEdits((prev) => ({ ...prev, [index]: { ...prev[index], source: e.target.value as MusicChapterPlan['source'] } }))}>
                    {(['my_files', 'library', 'local_ai', 'cloud'] as const).map((source) => <option key={source} value={source}>{t(`music.source.${source}`)}</option>)}
                  </select>
                  <label className={LABEL}>{t('music.gain')}<input type="number" min={-40} max={0} className={FIELD + ' w-16'} value={chapterEdits[index]?.volumeDb ?? chapter.volumeDb ?? settings.gainDb} onChange={(e) => setChapterEdits((prev) => ({ ...prev, [index]: { ...prev[index], volumeDb: Number(e.target.value) } }))} /></label>
                  <label className={LABEL}>{t('music.fadeIn')}<input type="number" min={0} max={5} step={0.1} className={FIELD + ' w-14'} value={chapterEdits[index]?.fadeInSec ?? chapter.fadeInSec ?? settings.fadeSec} onChange={(e) => setChapterEdits((prev) => ({ ...prev, [index]: { ...prev[index], fadeInSec: Number(e.target.value) } }))} /></label>
                  <label className={LABEL}>{t('music.fadeOut')}<input type="number" min={0} max={5} step={0.1} className={FIELD + ' w-14'} value={chapterEdits[index]?.fadeOutSec ?? chapter.fadeOutSec ?? settings.fadeOutSec ?? settings.fadeSec} onChange={(e) => setChapterEdits((prev) => ({ ...prev, [index]: { ...prev[index], fadeOutSec: Number(e.target.value) } }))} /></label>
                  <select className={FIELD} value={chapterEdits[index]?.loopMode ?? chapter.loopMode ?? settings.loopMode ?? 'loop'} onChange={(e) => setChapterEdits((prev) => ({ ...prev, [index]: { ...prev[index], loopMode: e.target.value as 'loop' | 'trim' } }))}><option value="loop">Loop</option><option value="trim">Trim</option></select>
                  <label className={LABEL}><input type="checkbox" checked={chapterEdits[index]?.duckUnderVoice ?? chapter.duckUnderVoice ?? settings.duckUnderVoice ?? true} onChange={(e) => setChapterEdits((prev) => ({ ...prev, [index]: { ...prev[index], duckUnderVoice: e.target.checked } }))} />{t('music.duck')}</label>
                  <input type="range" min={0} max={100} value={chapterEdits[index]?.duckStrength ?? chapter.duckStrength ?? settings.duckStrength ?? 50} onChange={(e) => setChapterEdits((prev) => ({ ...prev, [index]: { ...prev[index], duckStrength: Number(e.target.value) } }))} aria-label={t('music.duckStrength')} />
                </div>
                </DetailsSection>
              </li>
            ))}
          </ol>
        )}
      </Card>

      {view && (
        <Card>
          <CardTitle>{t('music.sfxTitle')}</CardTitle>
          {view.plan.sfx.length === 0 ? (
            <p className="mt-2 text-sm text-text-muted">{t('music.sfxNone')}</p>
          ) : (
            <ul className="mt-2 divide-y divide-border text-xs dark:divide-border">
              {view.plan.sfx.map((placement, index) => (
                <li key={`${placement.sceneIdx}-${index}`} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="w-16 text-text-muted">
                    {t('board.scene', { n: placement.sceneIdx + 1 })}
                  </span>
                  <span className="rounded bg-surface-raised px-1.5 py-0.5 text-[11px] text-text-muted dark:bg-surface-raised dark:text-text-muted">
                    {placement.trigger}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-text-muted">{placement.title}</span>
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
              className="mt-3 list-disc pl-5 text-[11px] text-warning dark:text-warning"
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
                <p className="text-sm text-text-muted">{t('music.libraryEmpty')}</p>
                <p className="mt-1 text-[11px] uppercase tracking-wide text-text-muted">
                  {t('music.roots')}
                </p>
                <ul className="mt-1 grid gap-0.5 font-mono text-[11px] text-text-muted">
                  {view.library.roots.map((root) => (
                    <li key={root} className="break-all">
                      {root}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="mt-1 text-[11px] text-text-muted">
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
          <DetailsSection label={t('music.sourceDetails')} className="mt-2" testId="music-source-licences">
          <ul className="space-y-1 text-xs text-text-muted">
            {tracks
              .filter((track) => view.plan.chapters.some((chapter) => chapter.trackId === track.id) || view.plan.sfx.some((placement) => placement.trackId === track.id))
              .map((track) => (
                <li key={track.id} data-testid={`music-licence-${track.id}`}>
                  <span className="font-medium text-text">{track.title}</span>
                  {' · '}{track.license?.name ?? 'Licence not recorded'}{' · '}{track.sourceUrl ?? track.file}
                </li>
              ))}
            {tracks.length === 0 && <li>No library files found.</li>}
          </ul>
          </DetailsSection>
        </Card>
      )}
    </div>
  );
}

export type { MusicPlan };







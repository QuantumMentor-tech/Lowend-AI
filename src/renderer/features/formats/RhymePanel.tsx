// Kids rhyme. Lyrics in, one picture per couplet out, and the sung lyric becomes
// the narration so the voice track and the karaoke captions share the same words.
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  RHYME_LINES_PER_PICTURE,
  type RhymeLinesPerPicture,
  type RhymePlan,
  type RhymeSettings,
} from '../../../shared/formats';
import { MUSIC_MOODS, type MusicMood } from '../../../shared/music';
import { rhymeScenes } from '../../../core/formats/service';
import { formatDuration, t } from '../../i18n';
import { getApi } from '../../lib/bridge';
import Button from '../../components/Button';
import { Card, CardTitle } from '../../components/Page';
import { formatScenes } from './scenes';

const FIELD =
  'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';
const LABEL = 'text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500';

export interface RhymePanelProps {
  projectId: string;
  lyrics: string;
  linesPerPicture: RhymeLinesPerPicture;
  settings: RhymeSettings;
  onLyrics(lyrics: string): void;
  onLinesPerPicture(value: RhymeLinesPerPicture): void;
  onSettings(settings: RhymeSettings): void;
  /** Replace the storyboard with the planned rhyme beats. */
  onBuild(scenes: ReturnType<typeof formatScenes>, title?: string): void;
}

const PER_LABEL: Record<RhymeLinesPerPicture, string> = {
  1: 'format.rhyme.one',
  2: 'format.rhyme.two',
  4: 'format.rhyme.four',
};

export default function RhymePanel({
  projectId,
  lyrics,
  linesPerPicture,
  settings,
  onLyrics,
  onLinesPerPicture,
  onSettings,
  onBuild,
}: RhymePanelProps) {
  const api = getApi();
  const [plan, setPlan] = useState<RhymePlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [writing, setWriting] = useState(false);
  const [topic, setTopic] = useState('');
  const [minutes, setMinutes] = useState(2);
  const [tone, setTone] = useState('warm');
  const [error, setError] = useState<string | null>(null);

  const planInput = useMemo(() => ({ lyrics, linesPerPicture, settings }), [lyrics, linesPerPicture, settings]);

  const planNow = useCallback(async () => {
    setBusy(true);
    try {
      setPlan(await api.formats.planRhyme(planInput));
    } catch {
      setPlan(null);
    } finally {
      setBusy(false);
    }
  }, [api, planInput]);

  // Re-plan as the user types or changes the music/karaoke settings.
  useEffect(() => {
    if (!lyrics.trim()) {
      setPlan(null);
      return;
    }
    const timer = setTimeout(() => void planNow(), 400);
    return () => clearTimeout(timer);
  }, [lyrics, planNow]);

  const writeNow = async () => {
    if (!topic.trim()) {
      setError(t('format.rhyme.needTopic'));
      return;
    }
    setWriting(true);
    setError(null);
    try {
      const result = await api.formats.writeRhyme({
        projectId,
        topic,
        minutes,
        tone,
        linesPerPicture,
        settings,
      });
      if (!result.ok) throw new Error(result.error.message);
      onLyrics(result.value.lyrics);
      onSettings({ ...settings, lyricsSource: 'ai' });
      setPlan(result.value.plan);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('format.rhyme.writeFailed'));
    } finally {
      setWriting(false);
    }
  };

  return (
    <Card>
      <CardTitle>{t('format.rhyme.title')}</CardTitle>
      <p className="mt-1 max-w-3xl text-xs text-slate-500 dark:text-slate-400">{t('format.rhyme.lede')}</p>

      <label className="mt-3 flex flex-col">
        <span className={LABEL}>{t('format.rhyme.lyrics')}</span>
        <textarea
          rows={12}
          spellCheck={false}
          data-testid="rhyme-lyrics"
          className={`${FIELD} font-mono text-[13px] leading-relaxed`}
          value={lyrics}
          placeholder={t('format.rhyme.lyricsPlaceholder')}
          onChange={(e) => {
            onLyrics(e.target.value);
            onSettings({ ...settings, lyricsSource: 'paste' });
          }}
        />
      </label>

      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="flex flex-col">
          <span className={LABEL}>{t('writer.topic')}</span>
          <input data-testid="rhyme-topic" className={FIELD} value={topic} onChange={(e) => setTopic(e.target.value)} />
        </label>
        <label className="flex flex-col">
          <span className={LABEL}>{t('writer.minutes')}</span>
          <input
            type="number"
            min={0.5}
            max={10}
            step={0.5}
            data-testid="rhyme-minutes"
            className={FIELD}
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value) || 2)}
          />
        </label>
        <label className="flex flex-col">
          <span className={LABEL}>{t('writer.tone')}</span>
          <input data-testid="rhyme-tone" className={FIELD} value={tone} onChange={(e) => setTone(e.target.value)} />
        </label>
        <Button
          variant="primary"
          data-testid="rhyme-write"
          disabled={busy || writing || !topic.trim()}
          className="mt-auto"
          onClick={() => void writeNow()}
        >
          {writing ? t('format.rhyme.writing') : t('format.rhyme.write')}
        </Button>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="flex flex-col">
          <span className={LABEL}>{t('format.rhyme.musicStyle')}</span>
          <select
            data-testid="rhyme-music-style"
            className={FIELD}
            value={settings.musicStyle}
            onChange={(e) => {
              const value = e.target.value;
              onSettings({
                ...settings,
                musicStyle: value === 'custom' ? 'custom' : (value as MusicMood),
              });
            }}
          >
            {MUSIC_MOODS.map((mood) => (
              <option key={mood} value={mood}>
                {t(`music.mood.${mood}`)}
              </option>
            ))}
            <option value="custom">{t('format.rhyme.custom')}</option>
          </select>
        </label>
        {settings.musicStyle === 'custom' && (
          <label className="flex flex-col">
            <span className={LABEL}>{t('format.rhyme.customStyle')}</span>
            <input
              data-testid="rhyme-custom-style"
              className={FIELD}
              value={settings.customStyle}
              placeholder={t('format.rhyme.customStylePlaceholder')}
              onChange={(e) => onSettings({ ...settings, customStyle: e.target.value })}
            />
          </label>
        )}
        <label className="flex flex-col">
          <span className={LABEL}>{t('format.rhyme.singer')}</span>
          <input
            data-testid="rhyme-singer"
            className={FIELD}
            value={settings.singer?.voice ?? ''}
            placeholder={t('format.rhyme.singerPlaceholder')}
            onChange={(e) => {
              const voice = e.target.value.trim();
              onSettings({ ...settings, singer: voice ? { provider: 'auto', voice, speed: 1 } : null });
            }}
          />
        </label>
        <label className="flex items-center gap-2 self-end">
          <input
            type="checkbox"
            data-testid="rhyme-karaoke"
            checked={settings.karaoke}
            onChange={(e) => onSettings({ ...settings, karaoke: e.target.checked })}
          />
          <span className={LABEL}>{t('format.rhyme.karaoke')}</span>
        </label>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <span className={LABEL}>{t('format.rhyme.linesPerPicture')}</span>
        <div className="inline-flex rounded-lg border border-slate-300 p-1 dark:border-slate-700" role="group">
          {RHYME_LINES_PER_PICTURE.map((value) => (
            <button
              key={value}
              type="button"
              data-testid={`rhyme-per-${value}`}
              aria-pressed={linesPerPicture === value}
              onClick={() => onLinesPerPicture(value)}
              className={
                linesPerPicture === value
                  ? 'rounded-md bg-indigo-500 px-2.5 py-1 text-xs font-medium text-white'
                  : 'rounded-md px-2.5 py-1 text-xs text-slate-600 dark:text-slate-300'
              }
            >
              {t(PER_LABEL[value])}
            </button>
          ))}
        </div>

        <span className="flex-1" />

        <Button
          variant="primary"
          data-testid="rhyme-build"
          disabled={busy || writing || !plan || plan.beats.length === 0}
          onClick={async () => {
            if (!plan) return;
            const scenes = formatScenes(rhymeScenes(plan));
            if (settings.singer?.provider && settings.singer.provider !== 'auto') {
              await Promise.all(
                scenes.map((scene) =>
                  api.sceneEdit.setOverride({
                    projectId,
                    sceneIdx: scene.idx,
                    override: {
                      voice: {
                        provider: settings.singer!.provider,
                        voice: settings.singer!.voice,
                        speed: settings.singer!.speed,
                      },
                    },
                  }),
                ),
              );
            }
            onBuild(scenes);
          }}
        >
          {t('format.rhyme.build')}
        </Button>
      </div>

      {error && <p className="mt-2 text-xs text-rose-600 dark:text-rose-300">{error}</p>}

      {plan && (
        <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400" data-testid="rhyme-summary">
          {t('format.rhyme.beats', {
            count: plan.pictureCount,
            duration: formatDuration(plan.estimatedSec),
          })}
        </p>
      )}

      {!lyrics.trim() && <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{t('format.rhyme.empty')}</p>}

      {plan && plan.warnings.length > 0 && (
        <ul data-testid="rhyme-warnings" className="mt-2 list-disc pl-5 text-[11px] text-amber-700 dark:text-amber-300">
          {plan.warnings.map((warning, index) => (
            <li key={index}>{warning}</li>
          ))}
        </ul>
      )}
    </Card>
  );
}

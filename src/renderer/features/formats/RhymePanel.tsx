// Kids rhyme. Lyrics in, one picture per couplet out, and the sung lyric becomes
// the narration so the voice track and the karaoke captions share the same words.
import { useCallback, useEffect, useState } from 'react';
import { RHYME_LINES_PER_PICTURE, type RhymeLinesPerPicture, type RhymePlan } from '../../../shared/formats';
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
  lyrics: string;
  linesPerPicture: RhymeLinesPerPicture;
  onLyrics(lyrics: string): void;
  onLinesPerPicture(value: RhymeLinesPerPicture): void;
  /** Replace the storyboard with the planned rhyme beats. */
  onBuild(scenes: ReturnType<typeof formatScenes>, title?: string): void;
}

const PER_LABEL: Record<RhymeLinesPerPicture, string> = {
  1: 'format.rhyme.one',
  2: 'format.rhyme.two',
  4: 'format.rhyme.four',
};

export default function RhymePanel({ lyrics, linesPerPicture, onLyrics, onLinesPerPicture, onBuild }: RhymePanelProps) {
  const api = getApi();
  const [plan, setPlan] = useState<RhymePlan | null>(null);
  const [busy, setBusy] = useState(false);

  const planNow = useCallback(async () => {
    setBusy(true);
    try {
      setPlan(await api.formats.planRhyme({ lyrics, linesPerPicture }));
    } catch {
      setPlan(null);
    } finally {
      setBusy(false);
    }
  }, [api, lyrics, linesPerPicture]);

  // Re-plan as the user types: the picture count is the thing they are tuning.
  useEffect(() => {
    if (!lyrics.trim()) {
      setPlan(null);
      return;
    }
    const timer = setTimeout(() => void planNow(), 400);
    return () => clearTimeout(timer);
  }, [lyrics, planNow]);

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
          onChange={(e) => onLyrics(e.target.value)}
        />
      </label>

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
          disabled={busy || !plan || plan.beats.length === 0}
          onClick={() => {
            if (!plan) return;
            onBuild(formatScenes(rhymeScenes(plan)));
          }}
        >
          {t('format.rhyme.build')}
        </Button>
      </div>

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

// Doodle / stick explainer and trailer. Both cut the scenes the user already has
// into a different shape; neither invents a second pipeline.
import { useCallback, useEffect, useState } from 'react';
import type { DoodlePlan, DoodleSettings, TrailerPlan, TrailerSettings } from '../../../shared/formats';
import type { Scene } from '../../../core/script';
import { doodleScenes, trailerScenes } from '../../../core/formats/service';
import { parseScript } from '../../../core/script';
import { formatDuration, t } from '../../i18n';
import { getApi } from '../../lib/bridge';
import Button from '../../components/Button';
import { Card, CardTitle } from '../../components/Page';
import { formatScenes } from './scenes';

const FIELD =
  'rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';
const LABEL = 'text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500';

const DOODLE_STYLES: DoodleSettings['style'][] = ['stick', 'doodle', 'whiteboard'];

const DEFAULT_DOODLE: DoodleSettings = {
  secondsPerPicture: 2,
  hardCuts: true,
  textCards: false,
  style: 'doodle',
};

const DEFAULT_TRAILER: TrailerSettings = {
  targetSec: 45,
  aspects: ['16:9'],
  includeTitleCard: true,
  includeEndCard: true,
};

function sceneInputs(scenes: Scene[]) {
  return scenes.map((scene) => ({
    idx: scene.idx,
    chapter: scene.chapter,
    narration: scene.narration,
    imgPrompt: scene.imgPrompt,
    estDurationSec: scene.estDurationSec,
  }));
}

export interface FormatToolsProps {
  projectId: string;
  title: string;
  thumbnail: string;
  scenes: Scene[];
  onBuild(scenes: ReturnType<typeof formatScenes>, title?: string): void;
}

export default function FormatTools({ projectId, title, thumbnail, scenes, onBuild }: FormatToolsProps) {
  const api = getApi();
  const [doodle, setDoodle] = useState<DoodleSettings>(DEFAULT_DOODLE);
  const [doodlePlan, setDoodlePlan] = useState<DoodlePlan | null>(null);
  const [trailer, setTrailer] = useState<TrailerSettings>(DEFAULT_TRAILER);
  const [trailerPlan, setTrailerPlan] = useState<TrailerPlan | null>(null);
  const [topic, setTopic] = useState('');
  const [minutes, setMinutes] = useState(3);
  const [tone, setTone] = useState('warm');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const planDoodle = useCallback(async () => {
    setBusy('doodle');
    try {
      setDoodlePlan(await api.formats.planDoodle({ scenes: sceneInputs(scenes), settings: doodle }));
    } catch {
      setDoodlePlan(null);
    } finally {
      setBusy(null);
    }
  }, [api, scenes, doodle]);

  const planTrailer = useCallback(async () => {
    setBusy('trailer');
    try {
      setTrailerPlan(
        await api.formats.planTrailer({
          projectId,
          title,
          thumbnail,
          scenes: sceneInputs(scenes),
          settings: trailer,
        }),
      );
    } catch {
      setTrailerPlan(null);
    } finally {
      setBusy(null);
    }
  }, [api, projectId, title, thumbnail, scenes, trailer]);

  const writeExplainer = useCallback(async () => {
    if (!topic.trim()) {
      setError(t('format.doodle.needTopic'));
      return;
    }
    setBusy('explainer');
    setError(null);
    try {
      const result = await api.formats.writeExplainer({
        projectId,
        topic,
        minutes,
        tone,
        settings: doodle,
        scenes: sceneInputs(scenes),
      });
      if (!result.ok) throw new Error(result.error.message);
      const written = parseScript(result.value.script).scenes.map((scene) => ({
        idx: scene.idx,
        chapter: scene.chapter,
        narration: scene.narration,
        imgPrompt: scene.imgPrompt,
        estDurationSec: scene.estDurationSec,
      }));
      setDoodlePlan(
        written.length ? await api.formats.planDoodle({ scenes: written, settings: doodle }) : result.value.plan,
      );
    } catch (err) {
      setDoodlePlan(null);
      setError(err instanceof Error ? err.message : t('format.doodle.writeFailed'));
    } finally {
      setBusy(null);
    }
  }, [api, projectId, topic, minutes, tone, doodle, scenes]);

  useEffect(() => {
    if (scenes.length === 0) {
      setDoodlePlan(null);
      setTrailerPlan(null);
      return;
    }
    const timer = setTimeout(() => void planDoodle(), 400);
    return () => clearTimeout(timer);
  }, [scenes, doodle, planDoodle]);

  useEffect(() => {
    if (scenes.length === 0) return;
    const timer = setTimeout(() => void planTrailer(), 400);
    return () => clearTimeout(timer);
  }, [scenes, trailer, planTrailer]);

  if (scenes.length === 0) return null;

  return (
    <div className="grid gap-4">
      <Card>
        <CardTitle>{t('format.doodle.title')}</CardTitle>
        <p className="mt-1 max-w-3xl text-xs text-slate-500 dark:text-slate-400">{t('format.doodle.lede')}</p>

        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col">
            <span className={LABEL}>{t('writer.topic')}</span>
            <input
              data-testid="doodle-topic"
              className={FIELD}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
            />
          </label>
          <label className="flex flex-col">
            <span className={LABEL}>{t('writer.minutes')}</span>
            <input
              type="number"
              min={0.5}
              max={20}
              step={0.5}
              data-testid="doodle-minutes"
              className={FIELD}
              value={minutes}
              onChange={(e) => setMinutes(Number(e.target.value) || 3)}
            />
          </label>
          <label className="flex flex-col">
            <span className={LABEL}>{t('writer.tone')}</span>
            <input data-testid="doodle-tone" className={FIELD} value={tone} onChange={(e) => setTone(e.target.value)} />
          </label>
          <Button
            data-testid="doodle-write"
            disabled={busy !== null || scenes.length === 0 || !topic.trim()}
            className="mt-auto"
            onClick={() => void writeExplainer()}
          >
            {busy === 'explainer' ? t('format.doodle.writing') : t('format.doodle.write')}
          </Button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2">
            <span className={LABEL}>{t('format.doodle.style')}</span>
            <select
              data-testid="doodle-style"
              className={FIELD}
              value={doodle.style}
              onChange={(e) => setDoodle((prev) => ({ ...prev, style: e.target.value as DoodleSettings['style'] }))}
            >
              {DOODLE_STYLES.map((style) => (
                <option key={style} value={style}>
                  {t(`format.doodle.${style}`)}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-2">
            <span className={LABEL}>{t('format.doodle.seconds')}</span>
            <input
              type="number"
              min={0.5}
              max={10}
              step={0.5}
              data-testid="doodle-seconds"
              className={FIELD + ' w-16'}
              value={doodle.secondsPerPicture}
              onChange={(e) => setDoodle((prev) => ({ ...prev, secondsPerPicture: Number(e.target.value) || 2 }))}
            />
          </label>

          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              data-testid="doodle-hard-cuts"
              checked={doodle.hardCuts}
              onChange={(e) => setDoodle((prev) => ({ ...prev, hardCuts: e.target.checked }))}
            />
            <span className={LABEL}>{t('format.doodle.hardCuts')}</span>
          </label>

          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              data-testid="doodle-text-cards"
              checked={doodle.textCards}
              onChange={(e) => setDoodle((prev) => ({ ...prev, textCards: e.target.checked }))}
            />
            <span className={LABEL}>{t('format.doodle.textCards')}</span>
          </label>

          <span className="flex-1" />

          <Button
            data-testid="doodle-build"
            disabled={busy !== null || !doodlePlan || doodlePlan.beats.length === 0}
            onClick={() => doodlePlan && onBuild(formatScenes(doodleScenes(doodlePlan)))}
          >
            {t('format.doodle.build')}
          </Button>
        </div>

        {error && <p className="mt-2 text-xs text-rose-600 dark:text-rose-300">{error}</p>}

        {doodlePlan && (
          <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400" data-testid="doodle-summary">
            {t('format.doodle.beats', {
              count: doodlePlan.pictureCount,
              duration: formatDuration(doodlePlan.durationSec),
            })}
          </p>
        )}
        {doodlePlan && doodlePlan.warnings.length > 0 && (
          <ul className="mt-2 list-disc pl-5 text-[11px] text-amber-700 dark:text-amber-300">
            {doodlePlan.warnings.map((warning, index) => (
              <li key={index}>{warning}</li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardTitle>{t('format.trailer.title')}</CardTitle>
        <p className="mt-1 max-w-3xl text-xs text-slate-500 dark:text-slate-400">{t('format.trailer.lede')}</p>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2">
            <span className={LABEL}>{t('format.trailer.target')}</span>
            <input
              type="number"
              min={10}
              max={180}
              step={5}
              data-testid="trailer-target"
              className={FIELD + ' w-16'}
              value={trailer.targetSec}
              onChange={(e) => setTrailer((prev) => ({ ...prev, targetSec: Number(e.target.value) || 45 }))}
            />
          </label>

          <div className="flex items-center gap-2" role="group" aria-label={t('format.trailer.aspects')}>
            <span className={LABEL}>{t('format.trailer.aspects')}</span>
            {(['16:9', '9:16'] as const).map((aspect) => {
              const on = trailer.aspects.includes(aspect);
              return (
                <button
                  key={aspect}
                  type="button"
                  data-testid={`trailer-aspect-${aspect}`}
                  aria-pressed={on}
                  onClick={() =>
                    setTrailer((prev) => ({
                      ...prev,
                      aspects: on ? prev.aspects.filter((value) => value !== aspect) : [...prev.aspects, aspect],
                    }))
                  }
                  className={
                    on
                      ? 'rounded-md bg-indigo-500 px-2 py-0.5 text-[11px] font-medium text-white'
                      : 'rounded-md border border-slate-300 px-2 py-0.5 text-[11px] text-slate-600 dark:border-slate-700 dark:text-slate-300'
                  }
                >
                  {aspect}
                </button>
              );
            })}
          </div>

          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              data-testid="trailer-title-card"
              checked={trailer.includeTitleCard}
              onChange={(e) => setTrailer((prev) => ({ ...prev, includeTitleCard: e.target.checked }))}
            />
            <span className={LABEL}>{t('format.trailer.titleCard')}</span>
          </label>

          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              data-testid="trailer-end-card"
              checked={trailer.includeEndCard}
              onChange={(e) => setTrailer((prev) => ({ ...prev, includeEndCard: e.target.checked }))}
            />
            <span className={LABEL}>{t('format.trailer.endCard')}</span>
          </label>

          <span className="flex-1" />

          <Button
            data-testid="trailer-build"
            disabled={busy !== null || !trailerPlan || trailerPlan.cuts.length === 0}
            onClick={() => {
              const cut = trailerPlan?.cuts[0];
              if (cut) onBuild(formatScenes(trailerScenes(cut)));
            }}
          >
            {t('format.trailer.build')}
          </Button>
        </div>

        {trailerPlan && (
          <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400" data-testid="trailer-summary">
            <p>
              {t('format.trailer.cuts', {
                count: trailerPlan.cuts.length,
                duration: formatDuration(trailerPlan.cuts[0]?.durationSec ?? 0),
              })}
            </p>
            {trailerPlan.hook && <p className="mt-0.5">{t('format.trailer.hook', { hook: trailerPlan.hook })}</p>}
          </div>
        )}
        {trailerPlan && trailerPlan.warnings.length > 0 && (
          <ul className="mt-2 list-disc pl-5 text-[11px] text-amber-700 dark:text-amber-300">
            {trailerPlan.warnings.map((warning, index) => (
              <li key={index}>{warning}</li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

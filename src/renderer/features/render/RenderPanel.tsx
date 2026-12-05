// "Build everything" panel: probe FFmpeg, choose the shape, run a preview or the
// full render, and follow the job with a progress bar and a learned ETA.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { JobInfo } from '../../../shared/types';
import type { RenderProbe, RenderSummary } from '../../../shared/timeline';
import type { VisualSettings } from '../../../shared/visuals';
import { PREVIEW_SCENES } from '../../../shared/timeline';
import { formatDuration, t } from '../../i18n';
import { getApi } from '../../lib/bridge';
import { useJobs } from '../../hooks/useJobs';
import Button from '../../components/Button';
import { Card, CardTitle, ProgressBar, StatusPill } from '../../components/Page';
import { Icon } from '../../components/Icon';
import type { ScriptWorkspace } from '../script/useScriptWorkspace';
import TimelineEditor from './TimelineEditor';
import ShortsPanel from './ShortsPanel';

const BUILD_JOB_ID = 'render.build';
const FIELD =
  'rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';

export default function RenderPanel({ workspace }: { workspace: ScriptWorkspace }) {
  const api = getApi();
  const { jobs, lastEvent, pause, resume, cancel } = useJobs();
  const [probe, setProbe] = useState<RenderProbe | null>(null);
  const [last, setLast] = useState<RenderSummary | null>(null);
  const [aspect, setAspect] = useState<'16:9' | '9:16'>('16:9');
  const [crossfadeSec, setCrossfadeSec] = useState(0.6);
  const [burnCaptions, setBurnCaptions] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const scenes = useMemo(() => {
    const castNames = new Map(workspace.project.cast.map((entity) => [entity.id, entity.name]));
    const placeNames = new Map(workspace.project.places.map((entity) => [entity.id, entity.name]));
    return workspace.project.scenes.map((scene) => ({
      idx: scene.idx,
      chapter: scene.chapter,
      narration: scene.narration,
      dialogue: scene.dialogue.map((line) => ({ speaker: line.speaker, text: line.text })),
      imgPrompt: scene.imgPrompt,
      characterNames: scene.characterIds.map((id) => castNames.get(id)).filter((name): name is string => Boolean(name)),
      placeName: scene.placeId ? (placeNames.get(scene.placeId) ?? null) : null,
    }));
  }, [workspace.project.scenes, workspace.project.cast, workspace.project.places]);

  const job: JobInfo | null = useMemo(() => jobs.find((entry) => entry.kind === BUILD_JOB_ID) ?? null, [jobs]);
  const active = job?.status === 'running' || job?.status === 'queued' || job?.status === 'paused';

  const refresh = useCallback(async () => {
    try {
      setProbe(await api.render.probe());
      setLast(await api.render.last(workspace.projectId));
    } catch {
      setProbe(null);
    }
  }, [api, workspace.projectId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // A finished build makes the new file the one to open.
  useEffect(() => {
    if (job?.status !== 'done') return;
    void api.render
      .last(workspace.projectId)
      .then((next) => setLast(next))
      .catch(() => undefined);
  }, [api, job?.status, job?.id, workspace.projectId]);

  const visualSettings: VisualSettings = useMemo(
    () => ({ pacing: 'normal', source: 'auto', aspect, mood: '' }),
    [aspect],
  );

  const build = async (preview: boolean) => {
    setBusy(preview ? 'preview' : 'full');
    setMessage(null);
    try {
      const result = await api.render.start({
        projectId: workspace.projectId,
        preview,
        scenes,
        visual: visualSettings,
        crossfadeSec,
        burnCaptions,
        look: workspace.look,
        myStyleId: workspace.myStyleId,
      });
      if (!result.ok) {
        setMessage({ tone: 'error', text: result.error ?? t('render.failed') });
        return;
      }
      setMessage({ tone: 'ok', text: preview ? t('render.previewQueued') : t('render.queued') });
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : t('render.failed') });
    } finally {
      setBusy(null);
    }
  };

  const openOutput = async () => {
    const result = await api.render.open(last?.mp4Path);
    if (!result.ok) setMessage({ tone: 'error', text: t('render.openFailed') });
  };

  const progress = job ? job.progress : 0;
  const statusMessage = lastEvent?.job.id === job?.id ? lastEvent?.message : null;
  const ready = Boolean(probe?.available) && scenes.length > 0;
  const previewCount = Math.min(PREVIEW_SCENES, scenes.length);

  return (
    <div className="space-y-4">
      <TimelineEditor workspace={workspace} />
      <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <CardTitle>{t('render.title')}</CardTitle>
          <p className="mt-1 max-w-3xl text-xs text-slate-500 dark:text-slate-400">{t('render.lede')}</p>
        </div>
        {job && <StatusPill status={job.status} />}
      </div>

      {probe && !probe.available && (
        <div
          data-testid="render-ffmpeg-missing"
          className="mt-3 whitespace-pre-line rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300"
        >
          {probe.error ?? t('render.needFfmpeg')}
        </div>
      )}

      {probe?.available && (
        <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400" data-testid="render-encoder">
          {t('render.encoder', { encoder: probe.encoder ?? 'libx264' })}
          {probe.hardware ? ' · ' + t('render.hardware') : ' · ' + t('render.cpu')}
          {probe.version ? ' · FFmpeg ' + probe.version : ''}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <div
          className="inline-flex rounded-lg border border-slate-300 p-1 dark:border-slate-700"
          role="group"
          aria-label={t('render.aspect')}
        >
          {(['16:9', '9:16'] as const).map((value) => (
            <button
              key={value}
              type="button"
              data-testid={'aspect-' + value}
              aria-pressed={aspect === value}
              onClick={() => setAspect(value)}
              className={
                aspect === value
                  ? 'rounded-md bg-indigo-500 px-2.5 py-1 text-xs font-medium text-white'
                  : 'rounded-md px-2.5 py-1 text-xs text-slate-600 dark:text-slate-300'
              }
            >
              {t(value === '16:9' ? 'render.wide' : 'render.vertical')}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-2 text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
          {t('render.crossfade')}
          <input
            type="number"
            min={0}
            max={2}
            step={0.1}
            data-testid="render-crossfade"
            className={FIELD + ' w-16'}
            value={crossfadeSec}
            onChange={(e) => {
              const next = Number(e.target.value);
              setCrossfadeSec(Number.isFinite(next) ? Math.min(2, Math.max(0, next)) : 0);
            }}
          />
        </label>

        <label className="flex items-center gap-1.5 text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
          <input
            type="checkbox"
            data-testid="render-burn-captions"
            checked={burnCaptions}
            onChange={(e) => setBurnCaptions(e.target.checked)}
          />
          {t('render.burnCaptions')}
        </label>

        <span className="flex-1" />

        <Button
          data-testid="render-preview"
          disabled={!ready || active || busy !== null}
          onClick={() => void build(true)}
        >
          {busy === 'preview' ? t('render.queueing') : t('render.previewFirst', { count: previewCount })}
        </Button>
        <Button
          variant="primary"
          data-testid="render-build"
          disabled={!ready || active || busy !== null}
          onClick={() => void build(false)}
        >
          <Icon name="play" className="h-4 w-4" />
          {busy === 'full' ? t('render.queueing') : t('render.buildAll')}
        </Button>
      </div>

      {message && (
        <p
          role="status"
          data-testid="render-message"
          className={
            message.tone === 'ok'
              ? 'mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
              : 'mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-500/10 dark:text-rose-300'
          }
        >
          {message.text}
        </p>
      )}

      {job && (
        <div className="mt-4 space-y-2" data-testid="render-job">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-xs text-slate-600 dark:text-slate-300" data-testid="render-progress-label">
              {t('render.progress', {
                done: job.completedSteps,
                total: job.totalSteps,
                percent: job.progress,
              })}
              {statusMessage ? ' · ' + statusMessage : ''}
            </span>
            <span className="flex gap-1.5">
              <Button data-testid="render-pause" onClick={() => void pause(job.id)} disabled={job.status !== 'running'}>
                <Icon name="pause" className="h-3.5 w-3.5" />
                {t('demo.pause')}
              </Button>
              <Button
                data-testid="render-resume"
                onClick={() => void resume(job.id)}
                disabled={job.status !== 'paused'}
              >
                <Icon name="play" className="h-3.5 w-3.5" />
                {t('demo.resume')}
              </Button>
              <Button
                variant="danger"
                data-testid="render-cancel"
                onClick={() => void cancel(job.id)}
                disabled={!active || job.status === 'paused'}
              >
                <Icon name="stop" className="h-3.5 w-3.5" />
                {t('demo.cancel')}
              </Button>
            </span>
          </div>
          <ProgressBar value={progress} testId="render-progress" />

          {job.status === 'failed' && job.error && (
            <p
              role="alert"
              className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-500/10 dark:text-rose-300"
            >
              {job.error}
            </p>
          )}

          <ol className="grid gap-1 pt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {job.steps.map((step) => (
              <li key={step.index} data-testid={`render-step-${step.index}`} data-status={step.status}>
                {step.index + 1}. {step.title}
                {step.cached ? ' · ' + t('demo.cacheHit') : ''}
              </li>
            ))}
          </ol>
        </div>
      )}

      {last && (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
          <span data-testid="render-last" className="text-slate-500 dark:text-slate-400">
            {t('render.last', {
              duration: formatDuration(last.durationSec),
              encoder: last.encoder,
            })}
            {last.preview ? ' · ' + t('render.previewBadge') : ''}
          </span>
          <span className="flex-1" />
          <Button data-testid="render-open" onClick={() => void openOutput()}>
            <Icon name="folder" className="h-4 w-4" />
            {t('render.openFolder')}
          </Button>
        </div>
      )}
      </Card>
      <ShortsPanel projectTitle={workspace.project.title} />
    </div>
  );
}

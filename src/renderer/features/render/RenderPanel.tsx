// Build stage: pre-flight checklist, mode selector, live stage/scene progress,
// failures with per-scene recovery, the finished video and the build history.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppSettings, JobInfo } from '../../../shared/types';
import type { RenderProbe, RenderSummary } from '../../../shared/timeline';
import type { BuildCheck, BuildFix, BuildMode, BuildOutputOverride, BuildPreflight } from '../../../shared/build';
import { BUILD_MODES } from '../../../shared/build';
import { mapBuildProgress } from '../../../core/build/progress';
import { mediaUrlFor } from '../../../shared/media';
import { formatDuration, t } from '../../i18n';
import { getApi } from '../../lib/bridge';
import { useJobs } from '../../hooks/useJobs';
import Button from '../../components/Button';
import ExportDisclosureCard from '../../components/ExportDisclosureCard';
import { Card, CardTitle, DetailsSection, ProgressBar, StatusPill } from '../../components/Page';
import { Icon } from '../../components/Icon';
import type { ScriptWorkspace } from '../script/useScriptWorkspace';
import TimelineEditor from './TimelineEditor';
import ShortsPanel from './ShortsPanel';

const BUILD_JOB_ID = 'render.build';
const FIELD =
  'rounded-lg border border-border bg-white px-2 py-1 text-xs dark:border-border dark:bg-surface dark:text-text';

const MODE_LABEL: Record<BuildMode, string> = {
  preview: 'build.mode.preview',
  full: 'build.mode.full',
  changed: 'build.mode.changed',
};

const MODE_HINT: Record<BuildMode, string> = {
  preview: 'build.mode.previewHint',
  full: 'build.mode.fullHint',
  changed: 'build.mode.changedHint',
};

function formatEta(sec: number | null): string {
  if (sec === null) return '';
  if (sec <= 0) return t('build.time.done');
  if (sec < 90) return t('build.time.seconds', { n: Math.round(sec) });
  const min = Math.round(sec / 60);
  return t('build.time.minutes', { n: min });
}

function formatBytes(bytes: number): string {
  if (!bytes) return '—';
  const mb = bytes / 1024 / 1024;
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(1)} MB`;
}

function formatUsd(value: number): string {
  if (!value) return '$0';
  return value < 0.1 ? `$${value.toFixed(3)}` : `$${value.toFixed(2)}`;
}

function checkIcon(status: BuildCheck['status']): 'check' | 'warning' | 'close' {
  if (status === 'pass') return 'check';
  if (status === 'warn') return 'warning';
  return 'close';
}

const CHECK_TONE: Record<BuildCheck['status'], string> = {
  pass: 'text-success',
  warn: 'text-warning',
  fail: 'text-danger',
};

const SCENE_TONE: Record<string, string> = {
  pending: 'bg-surface-raised dark:bg-surface-raised',
  running: 'bg-primary/100 animate-pulse',
  done: 'bg-success/100',
  cached: 'bg-success/70',
  failed: 'bg-danger/100',
  skipped: 'bg-surface-raised/40 dark:bg-surface-raised/40',
};

export interface RenderPanelProps {
  workspace: ScriptWorkspace;
  settings?: AppSettings | null;
  onOpenScene?(idx: number): void;
  onFix?(target: BuildFix): void;
}

export default function RenderPanel({ workspace, settings = null, onOpenScene, onFix }: RenderPanelProps) {
  const api = getApi();
  const { jobs, lastEvent, pause, resume, cancel } = useJobs();
  const [probe, setProbe] = useState<RenderProbe | null>(null);
  const [last, setLast] = useState<RenderSummary | null>(null);
  const [history, setHistory] = useState<RenderSummary[]>([]);
  const [preflight, setPreflight] = useState<BuildPreflight | null>(null);
  const [checking, setChecking] = useState(true);
  const [buildMode, setBuildMode] = useState<BuildMode>('preview');
  const [cap, setCap] = useState('');
  const [output, setOutput] = useState<BuildOutputOverride>({});
  const [crossfadeSec, setCrossfadeSec] = useState(settings?.render.crossfadeSec ?? 0.6);
  const [burnCaptions, setBurnCaptions] = useState(settings?.render.burnCaptions ?? true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const seenEvent = useRef(0);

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

  const job: JobInfo | null = useMemo(
    () => jobs.find((entry) => entry.kind === BUILD_JOB_ID) ?? null,
    [jobs],
  );
  const active = job?.status === 'running' || job?.status === 'queued' || job?.status === 'paused';
  const jobPreview = job ? Boolean(job.params.preview) || job.params.mode === 'preview' : buildMode === 'preview';

  const progress = useMemo(
    () =>
      job
        ? mapBuildProgress({
            job,
            scenes,
            preview: jobPreview,
            stepProgress: lastEvent?.job.id === job.id ? Math.round((lastEvent.progress ?? 0) * 100) : null,
          })
        : null,
[job, scenes, jobPreview, lastEvent?.progress, lastEvent?.job.id],  );

  const refresh = useCallback(async () => {
    try {
      setProbe(await api.render.probe());
    } catch {
      setProbe(null);
    }
    try {
      setLast(await api.render.last(workspace.projectId));
      setHistory(await api.render.history(workspace.projectId));
    } catch {
      setLast(null);
    }
  }, [api, workspace.projectId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const expectedDuration = useMemo(() => {
    const words = scenes.reduce(
      (sum, scene) =>
        sum +
        scene.narration.split(/\s+/).filter(Boolean).length +
        scene.dialogue.reduce((n, line) => n + line.text.split(/\s+/).filter(Boolean).length, 0),
      0,
    );
    return Math.max(5, words / 2.4);
  }, [scenes]);

  const runPreflight = useCallback(async () => {
    setChecking(true);
    try {
      const cover = buildMode === 'preview' ? Math.min(3, Math.max(1, scenes.length)) : scenes.length;
      const next = await api.render.preflight({
        projectId: workspace.projectId,
        scenes: scenes.length,
        sceneInputs: scenes,
        pictureSource: 'auto',
        previewScenes: cover,
        videoDurationSec: expectedDuration,
        script: workspace.form.script,
      });
      setPreflight(next);
    } catch {
      setPreflight(null);
    } finally {
      setChecking(false);
    }
  }, [api, workspace.projectId, scenes, buildMode, expectedDuration, workspace.form.script]);

  useEffect(() => {
    void runPreflight();
  }, [runPreflight]);

  // A finished build refreshes the result, history and the toast.
  useEffect(() => {
    if (job?.status !== 'done') return;
    void api.render
      .last(workspace.projectId)
      .then((next) => setLast(next))
      .catch(() => undefined);
    void api.render
      .history(workspace.projectId)
      .then(setHistory)
      .catch(() => undefined);
    setToast({ text: t('build.toastDone'), tone: 'ok' });
    const timer = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(timer);
  }, [api, job?.status, job?.id, workspace.projectId]);

  useEffect(() => {
    if (job?.status === 'failed') setToast({ text: t('build.toastFailed'), tone: 'error' });
  }, [job?.status]);

  // Live log, bounded so a long build cannot grow memory without limit.
  useEffect(() => {
    if (!lastEvent || !job || lastEvent.job.id !== job.id) return;
    if (lastEvent.at === seenEvent.current) return;
    seenEvent.current = lastEvent.at;
    const text =
      lastEvent.type === 'log'
        ? lastEvent.message
        : lastEvent.type === 'step-updated' && lastEvent.step
          ? `${lastEvent.step.title} · ${lastEvent.step.status}`
          : lastEvent.type === 'job-updated'
            ? `job ${lastEvent.job.status}`
            : null;
    if (text) setLog((prev) => [...prev.slice(-79), text]);
  }, [lastEvent, job]);

  useEffect(() => {
    setLog([]);
    seenEvent.current = 0;
  }, [job?.id]);

  const start = async (
    mode: BuildMode,
    extra: { forceScenes?: number[]; placeholders?: number[] } = {},
  ): Promise<void> => {
    if (!preflight?.ready && !extra.forceScenes && !extra.placeholders) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await api.render.start({
        projectId: workspace.projectId,
        mode,
        preview: mode === 'preview',
        scenes,
        visual: { pacing: 'normal', source: 'auto', aspect: '16:9', mood: '' },
        crossfadeSec,
        burnCaptions,
        look: workspace.look,
        myStyleId: workspace.myStyleId,
        output,
        spendingCapUsd: Number(cap) > 0 ? Number(cap) : null,
        forceScenes: extra.forceScenes,
        placeholders: extra.placeholders,
        estimate: preflight?.estimate,
      });
      if (!result.ok) {
        setMessage({ tone: 'error', text: result.error ?? t('build.failed') });
        return;
      }
      setMessage({
        tone: 'ok',
        text:
          mode === 'preview'
            ? t('build.queuedPreview')
            : mode === 'changed'
              ? t('build.queuedChanged')
              : t('build.queuedFull'),
      });
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : t('build.failed') });
    } finally {
      setBusy(false);
    }
  };

  const openOutput = async () => {
    const result = await api.render.open(last?.mp4Path);
    if (!result.ok) setMessage({ tone: 'error', text: t('render.openFailed') });
  };

  const goToOutput = async () => {
    const result = await api.settings.openOutputDir();
    if (!result.ok) setMessage({ tone: 'error', text: t('render.openFailed') });
  };

  const readyToStart = Boolean(preflight?.ready) && Boolean(probe?.available) && scenes.length > 0 && !active;
  const aspect = output.aspect ?? settings?.render.aspect ?? '16:9';
  const resolution = output.resolution ?? settings?.render.resolution ?? '1080p';
  const fps = output.fps ?? settings?.render.fps ?? 30;
  const failures = progress?.scenes.filter((scene) => scene.state === 'failed') ?? [];

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle>{t('render.title')}</CardTitle>
            <p className="mt-1 max-w-3xl text-xs text-text-muted">{t('build.lede')}</p>
          </div>
          {job && <StatusPill status={job.status} />}
        </div>

        {probe && !probe.available && (
          <div
            data-testid="render-ffmpeg-missing"
            className="mt-3 rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning"
          >
            <p>{t('render.needFfmpeg')}</p>
            {probe.error && (
              <details className="mt-2">
                <summary className="w-fit cursor-pointer underline underline-offset-2">FFmpeg details</summary>
                <p className="mt-2 whitespace-pre-line break-all">{probe.error}</p>
              </details>
            )}
          </div>
        )}

        {probe?.available && (
          <DetailsSection label={t('build.encodingDetails')} className="mt-2" testId="build-encoding-details">
            <p className="text-[11px] text-text-muted" data-testid="render-encoder">
              {t('render.encoder', { encoder: probe.encoder ?? 'libx264' })}
              {probe.hardware ? ' · ' + t('render.hardware') : ' · ' + t('render.cpu')}
              {probe.version ? ' · FFmpeg ' + probe.version : ''}
            </p>
          </DetailsSection>
        )}

        {/* pre-flight */}
        <section className="mt-4 rounded-lg border border-border bg-background p-4" data-testid="build-preflight">
          <h3 className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">
            {t('build.preflight')}
          </h3>
          {checking && !preflight ? (
            <p className="mt-2 text-xs text-text-muted">{t('build.preflightLoading')}</p>
          ) : (
            <ul className="mt-2 grid gap-1.5">
              {(preflight?.checks ?? []).map((check) => (
                <li
                  key={check.id}
                  data-testid={`build-check-${check.id}`}
                  data-status={check.status}
                  className="flex items-start gap-2 rounded-lg border border-border px-2.5 py-1.5 text-xs dark:border-border"
                >
                  <Icon name={checkIcon(check.status)} className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${CHECK_TONE[check.status]}`} />
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{t(`build.check.${check.id}`)}</span>
                    <span className="ml-1 text-text-muted">{check.detail}</span>
                  </span>
                  {check.fix && check.status !== 'pass' && (
                    <Button
                      data-testid={`build-fix-${check.id}`}
                      className="shrink-0"
                      onClick={() => onFix?.(check.fix as BuildFix)}
                    >
                      {t('build.fix')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {(preflight?.warnings.length ?? 0) > 0 && (
            <ul className="mt-2 space-y-1" data-testid="build-warnings">
              {preflight?.warnings.map((warning) => (
                <li key={warning} className="flex items-start gap-1.5 text-[11px] text-warning dark:text-warning">
                  <Icon name="warning" className="mt-0.5 h-3 w-3 shrink-0" />
                  {warning}
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* mode + options */}
        <div className="mt-4 grid gap-3 md:grid-cols-3" data-testid="build-modes">
          {BUILD_MODES.map((mode) => (
            <button
              key={mode}
              type="button"
              data-testid={`build-mode-${mode}`}
              aria-pressed={buildMode === mode}
              onClick={() => setBuildMode(mode)}
              className={`rounded-xl border p-2.5 text-left transition-colors ${
                buildMode === mode
                  ? 'border-primary bg-primary/10 dark:border-primary dark:bg-primary/10'
                  : 'border-border hover:bg-surface-raised dark:border-border dark:hover:bg-surface-raised/40'
              }`}
            >
              <span className="block text-xs font-semibold">{t(MODE_LABEL[mode])}</span>
              <span className="mt-0.5 block text-[11px] text-text-muted">{t(MODE_HINT[mode])}</span>
            </button>
          ))}
        </div>

        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-[11px] uppercase tracking-wide text-text-muted">
            {t('build.output')}
            <select
              className={FIELD}
              data-testid="build-output-aspect"
              value={aspect}
              onChange={(e) => setOutput((prev) => ({ ...prev, aspect: e.target.value as BuildOutputOverride['aspect'] }))}
            >
              <option value="16:9">{t('render.wide')} · 16:9</option>
              <option value="9:16">{t('render.vertical')} · 9:16</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[11px] uppercase tracking-wide text-text-muted">
            {t('build.resolution')}
            <select
              className={FIELD}
              data-testid="build-output-resolution"
              value={resolution}
              onChange={(e) =>
                setOutput((prev) => ({
                  ...prev,
                  resolution: e.target.value as BuildOutputOverride['resolution'],
                }))
              }
            >
              {(['720p', '1080p', '1440p', '2160p'] as const).map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[11px] uppercase tracking-wide text-text-muted">
            {t('build.fps')}
            <input
              type="number"
              min={12}
              max={60}
              step={1}
              className={`${FIELD} w-16`}
              data-testid="build-output-fps"
              value={fps}
              onChange={(e) => setOutput((prev) => ({ ...prev, fps: Number(e.target.value) || undefined }))}
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] uppercase tracking-wide text-text-muted">
            {t('build.spendCap')}
            <input
              type="number"
              min={0}
              step={0.5}
              placeholder={t('build.noCap')}
              className={`${FIELD} w-24`}
              data-testid="build-spend-cap"
              value={cap}
              onChange={(e) => setCap(e.target.value)}
            />
          </label>
          <label className="flex items-center gap-2 text-[11px] uppercase tracking-wide text-text-muted">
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
          <label className="flex items-center gap-1.5 text-[11px] uppercase tracking-wide text-text-muted">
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
            variant="primary"
            data-testid="build-start"
            disabled={!readyToStart || busy}
            onClick={() => void start(buildMode)}
          >
            <Icon name="play" className="h-4 w-4" />
            {busy ? t('render.queueing') : t('build.start')}
          </Button>
        </div>

        {preflight && !preflight.ready && (
          <div
            data-testid="build-blocked"
            className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger dark:bg-danger/10 dark:text-danger"
          >
            <p className="font-medium">{t('build.blocked')}</p>
            <ul className="mt-1 list-disc pl-4">
              {preflight.checks
                .filter((check) => check.status === 'fail')
                .map((check) => (
                  <li key={check.id}>{check.detail}</li>
                ))}
            </ul>
          </div>
        )}

        {message && (
          <p
            role="status"
            data-testid="render-message"
            className={
              message.tone === 'ok'
                ? 'mt-3 rounded-lg bg-success/10 px-3 py-2 text-xs text-success dark:bg-success/10 dark:text-success'
                : 'mt-3 rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger dark:bg-danger/10 dark:text-danger'
            }
          >
            {message.text}
          </p>
        )}

        {/* live build */}
        {job && progress && (
          <div className="mt-4 space-y-3 border-t border-border pt-3 dark:border-border" data-testid="render-job">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-xs text-text-muted" data-testid="render-progress-label">
                {t('render.progress', {
                  done: job.completedSteps,
                  total: job.totalSteps,
                  percent: job.progress,
                })}
                {progress.etaSec !== null && progress.etaSec > 0 ? ' · ' + formatEta(progress.etaSec) : ''}
              </span>
              <span className="flex gap-1.5">
                <Button data-testid="render-pause" onClick={() => void pause(job.id)} disabled={job.status !== 'running'}>
                  <Icon name="pause" className="h-3.5 w-3.5" />
                  {t('demo.pause')}
                </Button>
                <Button data-testid="render-resume" onClick={() => void resume(job.id)} disabled={job.status !== 'paused'}>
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
                  {t('build.stop')}
                </Button>
              </span>
            </div>
            <ProgressBar value={progress.overall} testId="render-progress" />

            <ol className="grid gap-1" data-testid="build-stages">
              {progress.stages.map((stage) => (
                <li
                  key={stage.id}
                  data-testid={`build-stage-${stage.id}`}
                  data-state={stage.state}
                  className="flex items-center gap-2 text-[11px]"
                >
                  <Icon
                    name={
                      stage.state === 'done'
                        ? 'check'
                        : stage.state === 'failed'
                          ? 'close'
                          : stage.state === 'running'
                            ? 'dot'
                            : 'clock'
                    }
                    className={`h-3.5 w-3.5 shrink-0 ${
                      stage.state === 'done'
                        ? 'text-success'
                        : stage.state === 'failed'
                          ? 'text-danger'
                          : stage.state === 'running'
                            ? 'text-primary'
                            : 'text-text-muted'
                    }`}
                  />
                  <span className="w-32 shrink-0 font-medium">{t(stage.label)}</span>
                  <span className="w-10 shrink-0 text-right tabular-nums">{stage.percent}%</span>
                  <span className="min-w-0 flex-1 text-text-muted">
                    {stage.state === 'pending' ? t('build.stage.waiting') : `${stage.done}/${stage.total}`}
                  </span>
                  <span className="w-16 shrink-0 text-right text-text-muted">
                    {stage.etaSec !== null ? formatEta(stage.etaSec) : ''}
                  </span>
                </li>
              ))}
            </ol>

            <div>
              <div className="flex items-baseline justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                  {t('build.scenes')}
                </span>
                <span className="text-[11px] text-text-muted">
                  {t('build.scenesLegend')}
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1" data-testid="build-scenes">
                {progress.scenes.map((scene) => (
                  <button
                    key={scene.idx}
                    type="button"
                    data-testid={`build-scene-${scene.idx}`}
                    data-state={scene.state}
                    title={`${t('build.scene')} ${scene.idx + 1}${scene.error ? ' · ' + scene.error : ''}`}
                    onClick={() => onOpenScene?.(scene.idx)}
                    className={`h-5 w-5 rounded-sm ${SCENE_TONE[scene.state] ?? SCENE_TONE.pending}`}
                  />
                ))}
              </div>
            </div>

            <details data-testid="build-log" className="rounded-lg border border-border px-2.5 py-1.5 dark:border-border">
              <summary className="cursor-pointer text-[11px] font-medium text-text-muted">
                {t('build.log')}
              </summary>
              <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap text-[11px] leading-4 text-text-muted">
                {log.length ? log.join('\n') : t('build.logEmpty')}
              </pre>
            </details>

            {job.status === 'failed' && job.error && (
              <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger dark:bg-danger/10 dark:text-danger">
                {job.error}
              </p>
            )}
          </div>
        )}

        {/* failures */}
        {failures.length > 0 && (
          <section
            data-testid="build-failures"
            className="mt-4 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs dark:border-danger/30 dark:bg-danger/10"
          >
            <p className="font-medium text-danger dark:text-danger">
              {t('build.failures', { count: failures.length })}
            </p>
            <ul className="mt-1 grid gap-1.5">
              {failures.map((scene) => (
                <li key={scene.idx} className="flex flex-wrap items-center gap-1.5 text-danger dark:text-danger">
                  <span className="min-w-0 flex-1">
                    {t('build.scene')} {scene.idx + 1}
                    {scene.error ? ` · ${scene.error}` : ''}
                  </span>
                  <Button data-testid={`build-retry-${scene.idx}`} onClick={() => void start('changed', { forceScenes: [scene.idx] })}>
                    {t('build.retry')}
                  </Button>
                  <Button data-testid={`build-switch-${scene.idx}`} onClick={() => onFix?.('models')}>
                    {t('build.switchProvider')}
                  </Button>
                  <Button
                    data-testid={`build-placeholder-${scene.idx}`}
                    onClick={() => void start('changed', { placeholders: [scene.idx], forceScenes: [scene.idx] })}
                  >
                    {t('build.usePlaceholder')}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* result */}
        {last && (
          <section className="mt-4 space-y-3 border-t border-border pt-3 dark:border-border" data-testid="build-result">
            <div className="flex flex-wrap items-center gap-2">
              <span data-testid="render-last" className="text-xs text-text-muted">
                {t('render.last', { duration: formatDuration(last.durationSec), encoder: last.encoder })}
                {last.preview ? ' · ' + t('render.previewBadge') : ''}
              </span>
              <span className="text-[11px] text-text-muted">
                {formatBytes(last.fileSizeBytes ?? 0)} · {formatDuration(last.durationSec)} ·{' '}
                {formatUsd(last.actualUsd ?? 0)}
              </span>
              <span className="flex-1" />
              <Button data-testid="render-open" onClick={() => void openOutput()}>
                <Icon name="folder" className="h-4 w-4" />
                {t('render.openFolder')}
              </Button>
              <Button data-testid="build-go-output" onClick={() => void goToOutput()}>
                {t('build.goOutput')}
              </Button>
              <Button data-testid="build-rebuild" onClick={() => void start(buildMode)} disabled={!readyToStart || busy}>
                {t('build.rebuild')}
              </Button>
            </div>
            <div className="studio-preview">
            <video
              data-testid="build-player"
              controls
              preload="metadata"
              className="max-h-80 w-full rounded-lg bg-black"
              src={mediaUrlFor(last.mp4Path)}
            />
            </div>
            <ExportDisclosureCard />
          </section>
        )}

        {/* history */}
        <section className="mt-4 border-t border-border pt-3 dark:border-border" data-testid="build-history">
          <h3 className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">
            {t('build.history')}
          </h3>
          {history.length === 0 ? (
            <p className="mt-1 text-[11px] text-text-muted">{t('build.noHistory')}</p>
          ) : (
            <ul className="mt-1 grid gap-1">
              {history.slice(0, 8).map((entry) => (
                <li
                  key={entry.id}
                  data-testid="build-history-item"
                  className="flex flex-wrap items-center gap-2 text-[11px] text-text-muted"
                >
                  <span className="font-medium text-text">{t(MODE_LABEL[entry.mode ?? 'full'])}</span>
                  <span>{new Date(entry.createdAt).toLocaleString()}</span>
                  <span>{formatDuration(entry.durationSec)}</span>
                  <span>{formatBytes(entry.fileSizeBytes ?? 0)}</span>
                  <span>
                    {t('build.costVsEstimate', {
                      actual: formatUsd(entry.actualUsd ?? 0),
                      low: formatUsd(entry.estimateLowUsd ?? 0),
                      high: formatUsd(entry.estimateHighUsd ?? 0),
                    })}
                  </span>
                  {(entry.failedScenes?.length ?? 0) > 0 && (
                    <span className="text-danger dark:text-danger">
                      {t('build.historyFailed', { count: entry.failedScenes?.length ?? 0 })}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {toast && (
          <p
            role={toast.tone === 'error' ? 'alert' : 'status'}
            data-testid="build-toast"
            data-tone={toast.tone}
            className={
              toast.tone === 'error'
                ? 'mt-3 rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger dark:bg-danger/10 dark:text-danger'
                : 'mt-3 rounded-lg bg-success/10 px-3 py-2 text-xs text-success dark:bg-success/10 dark:text-success'
            }
          >
            {toast.text}
          </p>
        )}
      </Card>
      <TimelineEditor workspace={workspace} />
      <ShortsPanel projectTitle={workspace.project.title} />
    </div>
  );
}

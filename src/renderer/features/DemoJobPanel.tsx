import { useEffect, useMemo, useState } from 'react';
import type { JobInfo, JobStatus } from '../../shared/types';
import { DEMO_JOB_ID } from '../../core/jobs/definitions';
import { t } from '../i18n';
import { useJobs } from '../hooks/useJobs';
import { Card, CardTitle, ProgressBar, StatusPill } from '../components/Page';
import Button from '../components/Button';
import { Icon } from '../components/Icon';

function newSalt(): string {
  return `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function stepDotClass(status: JobInfo['steps'][number]['status']): string {
  switch (status) {
    case 'done':
      return 'bg-emerald-500';
    case 'running':
      return 'bg-indigo-500 animate-pulse';
    case 'failed':
      return 'bg-rose-500';
    default:
      return 'bg-slate-300 dark:bg-slate-600';
  }
}

function secondsBetween(start: number, end: number): string {
  return `${((end - start) / 1000).toFixed(1)}s`;
}

export default function DemoJobPanel() {
  const { jobs, worker, start, pause, resume, cancel } = useJobs();
  const demo = useMemo<JobInfo | null>(() => jobs.find((j) => j.kind === DEMO_JOB_ID) ?? null, [jobs]);
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (demo?.status !== 'running') return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [demo?.status]);

  const active: boolean = demo?.status === 'running' || demo?.status === 'queued' || demo?.status === 'paused';

  const run = async (params: Record<string, unknown>) => {
    setError(null);
    const id = await start(DEMO_JOB_ID, params);
    if (!id) setError('The job engine did not accept the job (worker offline?).');
  };

  const startFresh = () => void run({ salt: newSalt(), stepMs: 1000 });
  const startCached = () => {
    const salt = typeof demo?.params.salt === 'string' ? demo.params.salt : 'default';
    void run({ salt, stepMs: 1000 });
  };

  const elapsed = demo?.startedAt
    ? secondsBetween(demo.startedAt, demo.finishedAt ?? (demo.status === 'running' ? now : Date.now()))
    : null;

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>{t('demo.title')}</CardTitle>
          <p className="mt-1 max-w-2xl text-sm text-slate-500 dark:text-slate-400">{t('demo.lede')}</p>
        </div>
        {demo && <StatusPill status={demo.status as JobStatus} />}
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="primary" data-testid="demo-start" onClick={startFresh} disabled={active}>
          <Icon name="play" className="h-4 w-4" />
          {t('demo.start')}
        </Button>
        <Button
          data-testid="demo-pause"
          onClick={() => demo && void pause(demo.id)}
          disabled={demo?.status !== 'running'}
        >
          <Icon name="pause" className="h-4 w-4" />
          {t('demo.pause')}
        </Button>
        <Button
          data-testid="demo-resume"
          onClick={() => demo && void resume(demo.id)}
          disabled={demo?.status !== 'paused'}
        >
          <Icon name="play" className="h-4 w-4" />
          {t('demo.resume')}
        </Button>
        <Button
          data-testid="demo-cancel"
          variant="danger"
          onClick={() => demo && void cancel(demo.id)}
          disabled={!demo || (demo.status !== 'running' && demo.status !== 'paused' && demo.status !== 'queued')}
        >
          <Icon name="stop" className="h-4 w-4" />
          {t('demo.cancel')}
        </Button>
        <Button data-testid="demo-run-cached" onClick={startCached} disabled={demo?.status !== 'done'}>
          <Icon name="refresh" className="h-4 w-4" />
          {t('demo.startCached')}
        </Button>
      </div>

      {error && (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300"
        >
          {error}
        </p>
      )}

      {!demo ? (
        <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">{t('demo.none')}</p>
      ) : (
        <div className="mt-5 space-y-3" data-testid="demo-job">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-sm text-slate-600 dark:text-slate-300" data-testid="job-progress-label">
              {t('demo.progress', { done: demo.completedSteps, total: demo.totalSteps, percent: demo.progress })}
            </span>
            <span className="text-xs text-slate-400 dark:text-slate-500" data-testid="job-elapsed">
              {elapsed ? t('demo.elapsed') + ': ' + elapsed : ''}
            </span>
          </div>
          <ProgressBar value={demo.progress} />

          {demo.recoveredCount > 0 && (
            <p
              data-testid="job-recovered"
              className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:bg-amber-500/10 dark:text-amber-300"
            >
              {t('demo.recovered', { count: demo.recoveredCount })}
            </p>
          )}

          {demo.status === 'failed' && demo.error && (
            <p
              role="alert"
              className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300"
            >
              {demo.error}
            </p>
          )}

          <ol className="grid gap-1.5 pt-1">
            {demo.steps.map((step) => (
              <li
                key={step.index}
                data-testid={`job-step-${step.index}`}
                data-status={step.status}
                className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300"
              >
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${stepDotClass(step.status)}`} />
                <span className="w-6 shrink-0 tabular-nums text-slate-400 dark:text-slate-500">{step.index + 1}</span>
                <span className="flex-1 truncate">{step.title}</span>
                {step.cached && (
                  <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-emerald-600 dark:text-emerald-300">
                    {t('demo.cacheHit')}
                  </span>
                )}
                {step.attempts > 1 && (
                  <span className="text-[10px] uppercase tracking-wide text-amber-600 dark:text-amber-300">
                    ×{step.attempts}
                  </span>
                )}
                <span className="w-14 shrink-0 text-right tabular-nums text-slate-400 dark:text-slate-500">
                  {step.durationMs == null ? '' : `${step.durationMs} ms`}
                </span>
              </li>
            ))}
          </ol>

          <p className="pt-1 text-[11px] text-slate-400 dark:text-slate-500">
            {t('demo.paramsSalt')}: <span className="font-mono">{String(demo.params.salt ?? '—')}</span>
          </p>
        </div>
      )}

      <div className="mt-5 flex flex-wrap gap-x-6 gap-y-1 border-t border-slate-200 pt-3 text-[11px] text-slate-400 dark:border-slate-800 dark:text-slate-500">
        <span data-testid="worker-state">
          {t('setup.workerState')}: {worker.state ?? (worker.ready ? t('engine.online') : worker.running ? t('engine.starting') : t('engine.offline'))}
        </span>
        <span>{t('engine.restarts', { count: worker.restarts })}</span>
        {worker.lastExitCode != null && <span>{t('engine.lastExit', { code: worker.lastExitCode })}</span>}
        {(worker.state === 'failed' || worker.state === 'stopping') && (
          <span className="text-rose-500">{t('engine.stateHint', { state: worker.state })}</span>
        )}
        <span>
          {t('setup.heartbeat')}:{' '}
          {worker.lastHeartbeatAt ? new Date(worker.lastHeartbeatAt).toLocaleTimeString() : t('setup.never')}
        </span>
      </div>
    </Card>
  );
}

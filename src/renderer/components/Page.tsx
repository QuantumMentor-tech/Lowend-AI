import type { ReactNode } from 'react';
import type { JobStatus } from '../../shared/types';
import { t } from '../i18n';
import { Icon, type IconName } from './Icon';

export function PageHeader({ title, lede }: { title: string; lede?: string }) {
  return (
    <header className="mb-8">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {lede && <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500 dark:text-slate-400">{lede}</p>}
    </header>
  );
}

export function Card({
  children,
  className = '',
  id,
}: {
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section
      id={id}
      className={`rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 ${className}`}
    >
      {children}
    </section>
  );
}

export function CardTitle({ children }: { children: ReactNode }) {
  return <h2 className="text-sm font-semibold tracking-wide text-slate-900 dark:text-slate-100">{children}</h2>;
}

export function EmptyState({ title, body, icon = 'dot' }: { title: string; body: string; icon?: IconName }) {
  return (
    <Card className="flex flex-col items-center gap-3 py-12 text-center">
      <div className="grid h-11 w-11 place-items-center rounded-full bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500">
        <Icon name={icon} />
      </div>
      <h2 className="text-sm font-semibold">{title}</h2>
      <p className="max-w-md text-sm text-slate-500 dark:text-slate-400">{body}</p>
      <span className="mt-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:bg-slate-800 dark:text-slate-400">
        {t('common.comingSoon')}
      </span>
    </Card>
  );
}

const STATUS_STYLE: Record<JobStatus, string> = {
  queued: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  running: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300',
  paused: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  failed: 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300',
  done: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
};

export function StatusPill({ status, label }: { status: JobStatus; label?: string }) {
  return (
    <span
      data-testid="job-status"
      data-status={status}
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_STYLE[status]}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {label ?? t(`status.${status}`)}
    </span>
  );
}

export function ProgressBar({ value, testId = 'job-progress' }: { value: number; testId?: string }) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div
      className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
      data-testid={testId}
      data-progress={clamped}
    >
      <div
        className="h-full rounded-full bg-indigo-500 transition-[width] duration-300 ease-out"
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

export function KeyValue({ label, value, mono = false }: { label: string; value: ReactNode; mono?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5 py-1.5">
      <dt className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">{label}</dt>
      <dd className={`break-all text-sm text-slate-700 dark:text-slate-200 ${mono ? 'font-mono text-xs' : ''}`}>
        {value}
      </dd>
    </div>
  );
}

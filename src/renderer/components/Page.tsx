// Compatibility layer for older screens: these helpers now render the design
// system's Card, Badge, ProgressBar and EmptyState, so pages inherit one set of
// tokens instead of local slate/indigo palettes.
import type { ReactNode } from 'react';
import type { JobStatus } from '../../shared/types';
import { t } from '../i18n';
import { Icon, type IconName } from './Icon';
import {
  Badge,
  Card as DsCard,
  EmptyState as DsEmptyState,
  ProgressBar as DsProgressBar,
} from '../design-system';

export function PageHeader({ title, lede }: { title: string; lede?: string }) {
  return (
    <header className="mb-8">
      <h1 className="text-title font-semibold tracking-tight">{title}</h1>
      {lede && <p className="mt-2 max-w-3xl text-body leading-6 text-text-muted">{lede}</p>}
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
    <DsCard id={id} className={className}>
      {children}
    </DsCard>
  );
}

export function CardTitle({ children }: { children: ReactNode }) {
  return <h2 className="text-section font-semibold tracking-wide text-title">{children}</h2>;
}

export function EmptyState({ title, body, icon = 'dot' }: { title: string; body: string; icon?: IconName }) {
  return (
    <DsEmptyState
      title={title}
      body={body}
      icon={icon}
      action={
        <Badge tone="neutral" icon="clock">
          {t('common.comingSoon')}
        </Badge>
      }
    />
  );
}

const STATUS_TONE: Record<JobStatus, 'neutral' | 'info' | 'warning' | 'danger' | 'success'> = {
  queued: 'neutral',
  running: 'info',
  paused: 'warning',
  failed: 'danger',
  done: 'success',
};

export function StatusPill({ status, label }: { status: JobStatus; label?: string }) {
  return (
    <span data-testid="job-status" data-status={status} className="inline-flex">
      <Badge tone={STATUS_TONE[status]} icon="dot">
        {label ?? t(`status.${status}`)}
      </Badge>
    </span>
  );
}

export function ProgressBar({ value, testId = 'job-progress' }: { value: number; testId?: string }) {
  return <DsProgressBar value={value} testId={testId} />;
}

export function KeyValue({ label, value, mono = false }: { label: string; value: ReactNode; mono?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5 py-1.5">
      <dt className="text-caption uppercase tracking-wide text-text-muted">{label}</dt>
      <dd className={`break-all text-body text-text ${mono ? 'font-mono text-caption' : ''}`}>{value}</dd>
    </div>
  );
}

export { Icon };

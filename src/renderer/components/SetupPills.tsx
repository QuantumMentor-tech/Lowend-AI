import type { EngineStatus } from '../../shared/types';
import type { SetupSnapshot } from '../../shared/setup';
import { useRef } from 'react';
import { Icon } from './Icon';

type Focus = 'hardware' | 'components' | 'engines' | 'doctor';

const CLASS_LABEL: Record<string, string> = {
  cloud: 'Cloud',
  cpu: 'CPU',
  gpu4: 'GPU 4GB',
  gpu8: 'GPU 8GB',
  gpu16: 'GPU 16GB+',
};

const TONE: Record<string, string> = {
  running: 'bg-success/100',
  starting: 'bg-warning animate-pulse',
  restarting: 'bg-warning animate-pulse',
  unhealthy: 'bg-danger/100',
  failed: 'bg-danger/100',
  stopping: 'bg-text-muted',
  stopped: 'bg-text-muted',
};

function Pill({
  label,
  tooltip,
  dot,
  onClick,
  testId,
}: {
  label: string;
  tooltip: string;
  dot: string;
  onClick: () => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      title={tooltip}
      onClick={onClick}
      className="inline-flex items-center gap-1 rounded-full border border-border bg-white/70 px-2 py-0.5 text-[10px] text-text-muted hover:border-primary/35 hover:text-primary dark:border-border dark:bg-surface/60 dark:text-text-muted dark:hover:border-primary dark:hover:text-primary"
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      <span className="max-w-28 truncate">{label}</span>
    </button>
  );
}

/** Top-bar pills backed by the Setup Center hardware/components/engine state. */
export default function SetupPills({
  engines,
  setup,
  onOpen,
}: {
  engines: EngineStatus[];
  setup: SetupSnapshot | null;
  onOpen: (focus: Focus) => void;
}) {
  const panel = useRef<HTMLDetailsElement>(null);
  const hardware = setup?.hardware;
  const engineIssues = engines.filter(
    (engine) => engine.kind !== 'worker' && engine.state !== 'running' && engine.state !== 'stopped',
  );
  const worker = engines.find((engine) => engine.kind === 'worker');
  const components = setup?.components;
  const missing = components ? components.total - components.installed : 0;

  if (!hardware && !components && !worker && !engineIssues.length) return null;
  const needsAttention = engineIssues.length > 0 || worker?.state === 'failed' || worker?.state === 'unhealthy';
  const open = (focus: Focus) => {
    if (panel.current) panel.current.open = false;
    onOpen(focus);
  };

  return (
    <details ref={panel} className="relative" data-testid="setup-pills"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !event.currentTarget.open) return;
        event.currentTarget.open = false;
        event.currentTarget.querySelector('summary')?.focus();
      }}>
      <summary className="flex cursor-pointer list-none items-center gap-1 rounded-md border border-border px-2 py-1 text-caption text-text-muted hover:bg-surface-raised focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
        <Icon name="info" className={needsAttention ? 'h-4 w-4 text-warning' : 'h-4 w-4'} />
        {needsAttention ? 'Check setup' : 'Setup status'}
      </summary>
      <div className="absolute right-0 z-30 mt-2 flex w-max max-w-64 flex-wrap items-center gap-1.5 rounded-lg border border-border bg-surface p-2 shadow-raised" aria-label="Setup shortcuts">
      {hardware && (
        <Pill
          testId="setup-pill-hardware"
          label={CLASS_LABEL[hardware.class] ?? hardware.class}
          tooltip={`${hardware.message}\n${hardware.recommendation}`}
          dot={hardware.limited ? 'bg-warning' : 'bg-success/100'}
          onClick={() => open('hardware')}
        />
      )}
      {components && (
        <Pill
          testId="setup-pill-components"
          label={`Components ${components.installed}/${components.total}`}
          tooltip={`${components.installed} installed, ${missing} not installed. Click to open the Setup Center.`}
          dot={missing > 0 ? 'bg-warning' : 'bg-success/100'}
          onClick={() => open('components')}
        />
      )}
      {worker && (
        <Pill
          testId="setup-pill-worker"
          label={worker.ready ? 'Worker ready' : 'Worker issue'}
          tooltip={`Job worker: ${worker.state}${worker.lastError ? ` — ${worker.lastError}` : ''}`}
          dot={worker.ready ? 'bg-success/100' : TONE[worker.state] ?? 'bg-danger/100'}
          onClick={() => open('engines')}
        />
      )}
      {engineIssues.map((engine) => (
        <Pill
          key={engine.id}
          testId={`setup-pill-engine-${engine.id}`}
          label={engine.label}
          tooltip={`${engine.label}: ${engine.state}${engine.lastError ? ` — ${engine.lastError}` : ''}`}
          dot={TONE[engine.state] ?? 'bg-danger/100'}
          onClick={() => open('engines')}
        />
      ))}
      </div>
    </details>
  );
}

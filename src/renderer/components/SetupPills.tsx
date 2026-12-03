import type { EngineStatus } from '../../shared/types';
import type { SetupSnapshot } from '../../shared/setup';

type Focus = 'hardware' | 'components' | 'engines' | 'doctor';

const CLASS_LABEL: Record<string, string> = {
  cloud: 'Cloud',
  cpu: 'CPU',
  gpu4: 'GPU 4GB',
  gpu8: 'GPU 8GB',
  gpu16: 'GPU 16GB+',
};

const TONE: Record<string, string> = {
  running: 'bg-emerald-500',
  starting: 'bg-amber-400 animate-pulse',
  restarting: 'bg-amber-400 animate-pulse',
  unhealthy: 'bg-rose-500',
  failed: 'bg-rose-500',
  stopping: 'bg-slate-400',
  stopped: 'bg-slate-400',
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
      className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white/70 px-2 py-0.5 text-[10px] text-slate-500 hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-400 dark:hover:border-indigo-500 dark:hover:text-indigo-300"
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
  const hardware = setup?.hardware;
  const engineIssues = engines.filter(
    (engine) => engine.kind !== 'worker' && engine.state !== 'running' && engine.state !== 'stopped',
  );
  const worker = engines.find((engine) => engine.kind === 'worker');
  const components = setup?.components;
  const missing = components ? components.total - components.installed : 0;

  return (
    <div className="flex items-center gap-1.5" data-testid="setup-pills" aria-label="Setup status">
      {hardware && (
        <Pill
          testId="setup-pill-hardware"
          label={CLASS_LABEL[hardware.class] ?? hardware.class}
          tooltip={`${hardware.message}\n${hardware.recommendation}`}
          dot={hardware.limited ? 'bg-amber-400' : 'bg-emerald-500'}
          onClick={() => onOpen('hardware')}
        />
      )}
      {components && (
        <Pill
          testId="setup-pill-components"
          label={`Components ${components.installed}/${components.total}`}
          tooltip={`${components.installed} installed, ${missing} not installed. Click to open the Setup Center.`}
          dot={missing > 0 ? 'bg-amber-400' : 'bg-emerald-500'}
          onClick={() => onOpen('components')}
        />
      )}
      {worker && (
        <Pill
          testId="setup-pill-worker"
          label={worker.ready ? 'Worker ready' : 'Worker issue'}
          tooltip={`Job worker: ${worker.state}${worker.lastError ? ` — ${worker.lastError}` : ''}`}
          dot={worker.ready ? 'bg-emerald-500' : TONE[worker.state] ?? 'bg-rose-500'}
          onClick={() => onOpen('engines')}
        />
      )}
      {engineIssues.map((engine) => (
        <Pill
          key={engine.id}
          testId={`setup-pill-engine-${engine.id}`}
          label={engine.label}
          tooltip={`${engine.label}: ${engine.state}${engine.lastError ? ` — ${engine.lastError}` : ''}`}
          dot={TONE[engine.state] ?? 'bg-rose-500'}
          onClick={() => onOpen('engines')}
        />
      ))}
    </div>
  );
}

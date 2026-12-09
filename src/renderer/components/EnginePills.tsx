import type { EngineStatus } from '../../shared/types';

const TONE: Record<string, string> = {
  running: 'bg-success/100',
  starting: 'bg-warning animate-pulse',
  restarting: 'bg-warning animate-pulse',
  unhealthy: 'bg-danger/100',
  failed: 'bg-danger/100',
  stopping: 'bg-text-muted',
  stopped: 'bg-text-muted',
};

/** Compact engine status shown in the app header. */
export default function EnginePills({ engines }: { engines: EngineStatus[] }) {
  const visible = engines.filter((engine) => engine.kind !== 'worker' || engine.running || engine.state !== 'stopped');
  if (visible.length === 0) return null;

  return (
    <div className="flex items-center gap-1.5" data-testid="engine-pills" aria-label="Engine status">
      {visible.map((engine) => (
        <span
          key={engine.id}
          title={`${engine.label}: ${engine.state}${engine.lastError ? ` — ${engine.lastError}` : ''}`}
          className="inline-flex items-center gap-1 rounded-full border border-border bg-white/70 px-2 py-0.5 text-[10px] text-text-muted dark:border-border dark:bg-surface/60 dark:text-text-muted"
        >
          <span className={`h-1.5 w-1.5 rounded-full ${TONE[engine.state] ?? 'bg-text-muted'}`} />
          <span className="max-w-24 truncate">{engine.label}</span>
        </span>
      ))}
    </div>
  );
}

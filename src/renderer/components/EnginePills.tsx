import type { EngineStatus } from '../../shared/types';

const TONE: Record<string, string> = {
  running: 'bg-emerald-500',
  starting: 'bg-amber-400 animate-pulse',
  restarting: 'bg-amber-400 animate-pulse',
  unhealthy: 'bg-rose-500',
  failed: 'bg-rose-500',
  stopping: 'bg-slate-400',
  stopped: 'bg-slate-400',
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
          className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white/70 px-2 py-0.5 text-[10px] text-slate-500 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-400"
        >
          <span className={`h-1.5 w-1.5 rounded-full ${TONE[engine.state] ?? 'bg-slate-400'}`} />
          <span className="max-w-24 truncate">{engine.label}</span>
        </span>
      ))}
    </div>
  );
}

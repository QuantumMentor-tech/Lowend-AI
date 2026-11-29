import { t } from '../i18n';
import { FLOW_STAGES, type FlowStage } from '../lib/flow';

export interface FlowRailProps {
  /** The stage the user is on, when it is one of ours. */
  current: FlowStage | null;
  /** Stages that cannot be entered yet (no scenes, nothing to build). */
  blocked: Partial<Record<FlowStage, string>>;
  onStage(stage: FlowStage): void;
}

/**
 * A one-line map of the pipeline. It is navigation, not a wizard: every stage is
 * reachable at any time, and a blocked stage says why in its tooltip instead of
 * disappearing.
 */
export default function FlowRail({ current, blocked, onStage }: FlowRailProps) {
  return (
    <nav aria-label={t('flow.label')} data-testid="flow-rail" className="mb-4 flex flex-wrap items-center gap-1.5">
      {FLOW_STAGES.map((stage, index) => {
        const reason = blocked[stage.id];
        const active = current === stage.id;
        return (
          <div key={stage.id} className="flex items-center gap-1.5">
            {index > 0 && <span className="text-[11px] text-slate-300 dark:text-slate-600">→</span>}
            <button
              type="button"
              data-testid={`flow-${stage.id}`}
              data-stage={stage.id}
              aria-current={active ? 'step' : undefined}
              title={reason ?? undefined}
              onClick={() => onStage(stage.id)}
              className={[
                'rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
                active
                  ? 'border-indigo-500 bg-indigo-500 text-white'
                  : reason
                    ? 'border-dashed border-slate-300 text-slate-400 dark:border-slate-700 dark:text-slate-500'
                    : 'border-slate-300 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800',
              ].join(' ')}
            >
              <span className="mr-1 opacity-60">{index + 1}</span>
              {t(stage.labelKey)}
            </button>
          </div>
        );
      })}
    </nav>
  );
}

import { useEffect, useRef } from 'react';
import { t } from '../../i18n';
import { Icon } from '../../components/Icon';
import { Button } from '../../design-system';
import {
  FLOW_STAGE_ORDER,
  nextStage,
  previousStage,
  type FlowStage,
  type StageStatusMap,
} from '../../../core/flow/status';

export interface StageStepperProps {
  current: FlowStage;
  statuses: StageStatusMap;
  savedAt: number | null;
  autosave?: boolean;
  onStage(stage: FlowStage): void;
}

const LABEL: Record<FlowStage, string> = {
  script: 'flow.script',
  voice: 'flow.voice',
  look: 'flow.look',
  cast: 'flow.cast',
  places: 'flow.places',
  storyboard: 'flow.storyboard',
  music: 'flow.music',
  build: 'flow.build',
};

function stageIcon(state: string): 'check' | 'dot' | 'warning' | null {
  if (state === 'done') return 'check';
  if (state === 'in_progress' || state === 'ready') return 'dot';
  if (state === 'needs_attention' || state === 'locked') return 'warning';
  return null;
}

export default function StageStepper({ current, statuses, savedAt, autosave = true, onStage }: StageStepperProps) {
  const currentIndex = FLOW_STAGE_ORDER.indexOf(current);
  const ref = useRef<HTMLElement>(null);
  const previous = previousStage(current);
  const next = nextStage(current);

  useEffect(() => {
    const node = ref.current?.querySelector<HTMLElement>(`[data-stage="${current}"]`);
    node?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [current]);

  return (
    <section className="mb-4 rounded-xl border border-border bg-surface p-3" data-testid="stage-stepper">
      <nav
        ref={ref}
        aria-label={t('flow.label')}
        className="flex items-start gap-1 overflow-x-auto pb-1"
        onKeyDown={(event) => {
          if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
          event.preventDefault();
          const target =
            event.key === 'ArrowRight'
              ? FLOW_STAGE_ORDER[Math.min(FLOW_STAGE_ORDER.length - 1, currentIndex + 1)]
              : FLOW_STAGE_ORDER[Math.max(0, currentIndex - 1)];
          if (target) onStage(target);
        }}
      >
        {FLOW_STAGE_ORDER.map((stage, index) => {
          const entry = statuses[stage];
          const icon = stageIcon(entry.status);
          const active = stage === current;
          return (
            <div key={stage} className="flex min-w-0 flex-1 items-start">
              <button
                type="button"
                role="tab"
                aria-selected={active}
                aria-current={active ? 'step' : undefined}
                data-testid={`stage-${stage}`}
                data-stage={stage}
                data-status={entry.status}
                title={`${t(LABEL[stage])}: ${entry.summary}`}
                onClick={() => onStage(stage)}
                className={`group flex min-w-0 flex-col items-center gap-1 rounded-lg px-1 py-1 text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${
                  active ? 'bg-primary/10' : ''
                }`}
              >
                <span
                  className={`grid h-8 w-8 shrink-0 place-items-center rounded-pill border text-[11px] font-semibold ${
                    entry.status === 'done'
                      ? 'border-success/50 bg-success/10 text-success'
                      : entry.status === 'needs_attention' || entry.status === 'locked'
                        ? 'border-warning/50 bg-warning/10 text-warning'
                        : active
                          ? 'border-primary bg-primary text-primary-contrast'
                          : 'border-border bg-surface text-text-muted'
                  }`}
                >
                  {icon ? <Icon name={icon} className="h-4 w-4" /> : index + 1}
                </span>
                <span className={`max-w-20 truncate text-caption ${active ? 'font-semibold text-text' : 'text-text-muted'}`}>
                  {t(LABEL[stage])}
                </span>
                <span className="hidden max-w-24 truncate text-[10px] text-text-muted sm:block">{entry.summary}</span>
              </button>
              {index < FLOW_STAGE_ORDER.length - 1 && (
                <span className="mt-4 h-0.5 min-w-2 flex-1 rounded-pill bg-border" aria-hidden="true">
                  <span
                    className="block h-full rounded-pill bg-primary transition-[width] duration-base"
                    style={{ width: index < currentIndex ? '100%' : '0%' }}
                  />
                </span>
              )}
            </div>
          );
        })}
      </nav>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
        <span className="inline-flex items-center gap-1.5 text-caption text-text-muted" data-testid="stage-autosave">
          {savedAt && <Icon name="check" className="h-3.5 w-3.5 text-success" />}
          {savedAt
            ? `Autosaved ${new Date(savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
            : autosave ? 'Studio autosave on' : 'Unsaved draft'}
        </span>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            size="sm"
            data-testid="stage-back"
            disabled={!previous}
            onClick={() => previous && onStage(previous)}
            icon={<Icon name="chevron-right" className="rotate-180" />}
          >
            Back
          </Button>
          <Button
            variant="primary"
            size="sm"
            data-testid="stage-next"
            disabled={!next}
            onClick={() => next && onStage(next)}
            icon={<Icon name="chevron-right" />}
          >
            Next
          </Button>
        </div>
      </div>
    </section>
  );
}

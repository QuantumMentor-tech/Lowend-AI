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
    <section className="mb-4 rounded-lg border border-border bg-surface" data-testid="stage-stepper">
      <nav
        ref={ref}
        aria-label={t('flow.label')}
        className="scrollbar-thin flex items-stretch overflow-x-auto px-2"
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
        {FLOW_STAGE_ORDER.map((stage) => {
          const entry = statuses[stage];
          const icon = stageIcon(entry.status);
          const active = stage === current;
          return (
              <button
                key={stage}
                type="button"
                role="tab"
                aria-selected={active}
                aria-current={active ? 'step' : undefined}
                data-testid={`stage-${stage}`}
                data-stage={stage}
                data-status={entry.status}
                title={`${t(LABEL[stage])}: ${entry.summary}`}
                onClick={() => onStage(stage)}
                className={`flex min-h-11 shrink-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-caption font-medium transition-colors focus-visible:-outline-offset-2 ${
                  active ? 'border-primary bg-primary/8 text-primary' : 'border-transparent text-text-muted hover:bg-surface-raised hover:text-text'
                }`}
              >
                {icon && <Icon name={icon} className={`h-3.5 w-3.5 shrink-0 ${icon === 'check' ? 'text-success' : icon === 'warning' ? 'text-warning' : ''}`} />}
                <span>{t(LABEL[stage])}</span>
              </button>
          );
        })}
      </nav>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-1.5">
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

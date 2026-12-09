import { formatUsd } from '../../../core/providers/pricing';
import type { AiEstimate } from '../../../shared/providers';
import { t } from '../../i18n';

/**
 * Shows what the next paid call is expected to cost. Rendered next to every
 * action that spends money.
 */
export default function CostBadge({
  estimate,
  testId = 'cost-badge',
}: {
  estimate: AiEstimate | null;
  testId?: string;
}) {
  if (!estimate) return null;

  if (!estimate.available) {
    return (
      <span
        data-testid={testId}
        data-available="false"
        title={estimate.reason ?? t('ai.noProvider')}
        className="rounded-full bg-surface-raised px-2 py-0.5 text-[11px] text-text-muted dark:bg-surface-raised dark:text-text-muted"
      >
        {t('ai.noProvider')}
      </span>
    );
  }

  const breakdown = estimate.estimate.breakdown.map((b) => `${b.label}: ${formatUsd(b.amount)}`).join('\n');
  const low = estimate.estimate.low ?? estimate.estimate.amount;
  const high = estimate.estimate.high ?? estimate.estimate.amount;
  return (
    <span
      data-testid={testId}
      data-available="true"
      data-amount={estimate.estimate.amount}
      data-low={low}
      data-high={high}
      title={[estimate.provider, estimate.model, breakdown, estimate.estimate.note].filter(Boolean).join('\n')}
      className="rounded-full bg-success/10 px-2 py-0.5 font-mono text-[11px] text-success dark:bg-success/10 dark:text-success"
    >
      {high > low
        ? `≈ ${formatUsd(low)}–${formatUsd(high)}`
        : t('ai.costBadge', { amount: formatUsd(low) })}
    </span>
  );
}

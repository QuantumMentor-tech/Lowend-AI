import { t } from '../i18n';
import { Card, CardTitle, PageHeader } from '../components/Page';
import CostLedgerPanel from '../features/ai/CostLedgerPanel';
import WhatItCostsPanel from '../features/costs/WhatItCostsPanel';
import type { SettingsController } from '../hooks/useSettings';

export default function LedgerPage({ controller }: { controller: SettingsController }) {
  const { state, update } = controller;
  const autoPause = state?.settings.costGuard.autoPauseOverEstimate ?? false;

  return (
    <div>
      <PageHeader title={t('ledger.title')} lede={t('ledger.lede')} />
      <div className="studio-split">
      <WhatItCostsPanel />
      <Card className="mb-4">
        <CardTitle>Cost guard</CardTitle>
        <p className="mt-2 text-xs text-text-muted">
          Estimates show a low–high range including retries. Every attempt is recorded at actual
          provider cost. When enabled, new batch items pause once actual spend exceeds 120% of the
          plan estimate.
        </p>
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            data-testid="auto-pause-over-estimate"
            checked={autoPause}
            onChange={(event) =>
              void update({ costGuard: { autoPauseOverEstimate: event.target.checked } })
            }
          />
          Auto-pause at +20% over estimate
        </label>
      </Card>
      </div>
      <CostLedgerPanel />
    </div>
  );
}

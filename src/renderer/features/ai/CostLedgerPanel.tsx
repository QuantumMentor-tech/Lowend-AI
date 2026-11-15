import { useCallback, useEffect, useState } from 'react';
import type { LedgerSnapshot } from '../../../shared/providers';
import { formatUsd } from '../../../core/providers/pricing';
import { getApi } from '../../lib/bridge';
import { t } from '../../i18n';
import { Card, CardTitle } from '../../components/Page';
import Button from '../../components/Button';

const EMPTY: LedgerSnapshot = { rows: [], totals: { calls: 0, estimated: 0, actual: 0, currency: 'USD' } };

export default function CostLedgerPanel() {
  const [snapshot, setSnapshot] = useState<LedgerSnapshot>(EMPTY);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const next = await getApi().costs.ledger(50);
      setSnapshot(next);
    } catch {
      setSnapshot(EMPTY);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <CardTitle>{t('ledger.title')}</CardTitle>
          <p className="mt-1 max-w-2xl text-xs text-slate-500 dark:text-slate-400">{t('ledger.lede')}</p>
        </div>
        <Button data-testid="ledger-refresh" onClick={() => void load()} disabled={loading}>
          {loading ? t('common.loading') : t('ledger.refresh')}
        </Button>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-3 text-center">
        <div className="rounded-lg bg-slate-50 p-2 dark:bg-slate-950/60">
          <div className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
            {t('ledger.calls')}
          </div>
          <div className="text-lg font-semibold tabular-nums" data-testid="ledger-calls">
            {snapshot.totals.calls}
          </div>
        </div>
        <div className="rounded-lg bg-slate-50 p-2 dark:bg-slate-950/60">
          <div className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
            {t('ledger.estimated')}
          </div>
          <div className="text-lg font-semibold tabular-nums" data-testid="ledger-estimated">
            {formatUsd(snapshot.totals.estimated)}
          </div>
        </div>
        <div className="rounded-lg bg-slate-50 p-2 dark:bg-slate-950/60">
          <div className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
            {t('ledger.actual')}
          </div>
          <div
            className="text-lg font-semibold tabular-nums text-emerald-600 dark:text-emerald-300"
            data-testid="ledger-actual"
          >
            {formatUsd(snapshot.totals.actual)}
          </div>
        </div>
      </div>

      {snapshot.rows.length === 0 ? (
        <p className="mt-4 text-xs text-slate-500 dark:text-slate-400" data-testid="ledger-empty">
          {t('ledger.empty')}
        </p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs" data-testid="ledger-table">
            <thead className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
              <tr>
                <th className="py-1 pr-3 font-medium">{t('ledger.when')}</th>
                <th className="py-1 pr-3 font-medium">{t('ledger.action')}</th>
                <th className="py-1 pr-3 font-medium">{t('ledger.provider')}</th>
                <th className="py-1 pr-3 text-right font-medium">{t('ledger.estimated')}</th>
                <th className="py-1 pr-3 text-right font-medium">{t('ledger.actual')}</th>
                <th className="py-1 font-medium">{t('ledger.status')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {snapshot.rows.map((row) => (
                <tr key={row.id} data-testid="ledger-row" data-status={row.status}>
                  <td className="py-1.5 pr-3 text-slate-500 dark:text-slate-400">
                    {new Date(row.createdAt).toLocaleTimeString()}
                  </td>
                  <td className="py-1.5 pr-3">{row.action}</td>
                  <td className="py-1.5 pr-3 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {row.provider} · {row.model}
                  </td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{formatUsd(row.estimated)}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{formatUsd(row.actual)}</td>
                  <td className="py-1.5">
                    <span
                      className={
                        row.status === 'ok'
                          ? 'rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
                          : 'rounded-full bg-rose-50 px-2 py-0.5 text-[11px] text-rose-700 dark:bg-rose-500/10 dark:text-rose-300'
                      }
                    >
                      {row.status === 'ok' ? t('ledger.ok') : (row.errorCode ?? t('ledger.failed'))}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

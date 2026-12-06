import { useEffect, useState } from 'react';
import type { LicenseStatus } from '../../shared/license';
import { getApi } from '../lib/bridge';
import { Card, CardTitle, PageHeader } from '../components/Page';
import Button from '../components/Button';

const FIELD_LABEL = 'block text-[11px] uppercase tracking-wide text-slate-400';
const FIELD =
  'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';

const STATE_LABEL: Record<string, string> = {
  free: 'Free',
  active: 'Pro active',
  expired: 'Expired',
  moved: 'Moved PC',
  invalid: 'Invalid key',
  'clock-rollback': 'Clock problem',
};

export default function ProPage() {
  const api = getApi();
  const [status, setStatus] = useState<LicenseStatus | null>(null);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    void api.license.status().then(setStatus).catch(() => setStatus(null));
  }, [api]);

  const activate = async () => {
    setBusy(true);
    setMessage('');
    try {
      const next = await api.license.activate(key.trim());
      setStatus(next);
      setMessage(next.message);
      if (next.state === 'active') setKey('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const tone =
    status?.state === 'active'
      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
      : status?.state === 'free'
        ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
        : 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300';

  return (
    <div>
      <PageHeader title="Pro" lede="Activate an offline licence key. Free features never require a key." />
      <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <CardTitle>Licence</CardTitle>
            <span className={`rounded-full px-2.5 py-1 text-xs ${tone}`} data-testid="license-status">
              {STATE_LABEL[status?.state ?? 'free']}
            </span>
          </div>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            {status?.message ?? 'Checking licence…'}
          </p>
          {status?.email && (
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {status.email} · {status.tier} · expires {status.expires ?? 'never'}
              {status.machineBound ? ' · bound to this PC' : ' · not machine-bound'}
            </p>
          )}
          <label className={`${FIELD_LABEL} mt-4 block`}>
            Licence key
            <textarea
              rows={3}
              data-testid="license-field"
              className={FIELD}
              value={key}
              onChange={(event) => setKey(event.target.value)}
              placeholder="Paste the licence key from your purchase email"
            />
          </label>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button data-testid="license-activate" disabled={busy || !key.trim()} onClick={() => void activate()}>
              Activate
            </Button>
            <Button
              variant="ghost"
              data-testid="license-deactivate"
              onClick={() =>
                void api.license.deactivate().then((next) => {
                  setStatus(next);
                  setMessage(next.message);
                })
              }
            >
              Remove licence
            </Button>
            <Button
              variant="ghost"
              onClick={() => setMessage('Pro is purchased from the Lowend website; the licence key arrives by email. Free features remain available without it.')}
            >
              Get Pro
            </Button>
          </div>
          {message && <p role="status" className="mt-3 text-xs text-indigo-600 dark:text-indigo-300">{message}</p>}
        </Card>

        <Card>
          <CardTitle>Moving to a new PC</CardTitle>
          <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
            If this key is bound to another PC, the app shows a friendly “moved” message and keeps all
            free features working. Contact support with the purchase email to transfer the licence.
            Offline keys can be copied, so transfers are limited by the admin tool; an optional online
            check can revoke a key when the app is online.
          </p>
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            Free features are never locked. Expensive provider calls stay server-side and are billed by
            the provider; the licence unlocks local Pro conveniences.
          </p>
        </Card>
      </div>
    </div>
  );
}

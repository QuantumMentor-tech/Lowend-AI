import { useEffect, useState } from 'react';
import type { LicenseStatus } from '../../shared/license';
import { getApi } from '../lib/bridge';
import { Card, CardTitle, PageHeader } from '../components/Page';
import Button from '../components/Button';

const FIELD_LABEL = 'block text-[11px] uppercase tracking-wide text-text-muted';
const FIELD =
  'mt-1 w-full rounded-lg border border-border bg-white px-3 py-2 font-mono text-xs dark:border-border dark:bg-surface dark:text-text';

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
      ? 'bg-success/10 text-success dark:bg-success/10 dark:text-success'
      : status?.state === 'free'
        ? 'bg-surface-raised text-text-muted dark:bg-surface-raised dark:text-text-muted'
        : 'bg-warning/10 text-warning dark:bg-warning/10 dark:text-warning';

  return (
    <div>
      <PageHeader title="Pro" lede="Activate an offline licence key. Free features never require a key." />
      <div className="studio-split">
        <Card>
          <div className="studio-section-header flex flex-wrap items-start justify-between gap-2">
            <CardTitle>Licence</CardTitle>
            <span className={`rounded-full px-2.5 py-1 text-xs ${tone}`} data-testid="license-status">
              {STATE_LABEL[status?.state ?? 'free']}
            </span>
          </div>
          <p className="mt-2 text-sm text-text-muted">
            {status?.message ?? 'Checking licence…'}
          </p>
          {status?.email && (
            <p className="mt-1 text-xs text-text-muted">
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
            <Button variant="primary" data-testid="license-activate" disabled={busy || !key.trim()} onClick={() => void activate()}>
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
          {message && <p role="status" className="mt-3 text-xs text-primary dark:text-primary">{message}</p>}
        </Card>

        <Card>
          <CardTitle>Moving to a new PC</CardTitle>
          <p className="mt-2 text-sm leading-6 text-text-muted">
            If this key is bound to another PC, the app shows a friendly “moved” message and keeps all
            free features working. Contact support with the purchase email to transfer the licence.
            Offline keys can be copied, so transfers are limited by the admin tool; an optional online
            check can revoke a key when the app is online.
          </p>
          <p className="mt-3 text-xs text-text-muted">
            Free features are never locked. Expensive provider calls stay server-side and are billed by
            the provider; the licence unlocks local Pro conveniences.
          </p>
        </Card>
      </div>
    </div>
  );
}

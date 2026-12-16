import { useEffect, useState } from 'react';
import type { CatalogView, ModelRouting, Offering } from '../../shared/providers';
import type { SecretMeta } from '../../shared/types';
import { ACCOUNT_PROVIDERS, PROVIDERS } from '../../core/settings/providers';
import { formatUsd } from '../../core/providers/pricing';
import { getApi } from '../lib/bridge';
import { Card, CardTitle, PageHeader } from '../components/Page';
import Button from '../components/Button';

const FIELD =
  'w-full rounded-lg border border-border bg-white px-3 py-1.5 font-mono text-xs dark:border-border dark:bg-surface dark:text-text';

const NOTES: Record<string, string> = {
  openrouter: 'One account for many text models and some image models. Best when you want a single key for AI writing.',
  gemini: 'One Gemini API key for scripts, narration, Nano Banana images, Omni video, and Lyria music when available to your API project.',
  huggingface: 'Chat models served through Hugging Face Inference Providers.',
  higgsfield: 'Direct generation is unavailable here. You can import clips made on Higgsfield into the Storyboard.',
  fal: 'Hosted image, video and audio endpoints. Often the best price for stills and short clips.',
  elevenlabs: 'Premium voices, narration and sound effects. Use it when voice quality matters most.',
};

const TASKS: Array<{ id: keyof ModelRouting; label: string }> = [
  { id: 'llm', label: 'Script / AI text' },
  { id: 'image', label: 'Images' },
  { id: 'video', label: 'Video scenes' },
  { id: 'tts', label: 'Voice' },
  { id: 'music', label: 'Music' },
  { id: 'sfx', label: 'SFX' },
];

function priceLabel(offering: Offering): string {
  const p = offering.pricing;
  if (p.unit === 'llm_tokens') {
    return `${formatUsd(p.inputPer1k ?? 0)}/1k in · ${formatUsd(p.outputPer1k ?? 0)}/1k out`;
  }
  return `${formatUsd(p.perUnit ?? 0)}/${p.unit.replace('_', ' ')}`;
}

export default function AccountsPage() {
  const api = getApi();
  const [metas, setMetas] = useState<SecretMeta[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [feedback, setFeedback] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [catalog, setCatalog] = useState<CatalogView | null>(null);
  const [routingBusy, setRoutingBusy] = useState(false);

  const load = async () => {
    try {
      const [nextMetas, view] = await Promise.all([api.keys.list(), api.ai.catalog()]);
      setMetas(nextMetas);
      setCatalog(view);
    } catch {
      setMessage('Could not load accounts.');
    }
  };

  useEffect(() => {
    void load();
    return api.ai.onCatalogUpdated?.(setCatalog);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const connect = async (provider: string) => {
    const show = (ok: boolean, text: string) => {
      setFeedback((prev) => ({ ...prev, [provider]: { ok, text } }));
    };
    const key = (drafts[provider] ?? '').trim();
    if (!key) {
      show(false, 'Paste an API key first.');
      return;
    }
    setBusy(provider);
    show(true, 'Checking the key with the provider…');
    try {
      const result = await api.keys.connect(provider, key);
      show(result.ok, result.message);
      if (result.ok) {
        setDrafts((prev) => ({ ...prev, [provider]: '' }));
        await load();
      }
    } catch {
      show(false, 'The app could not complete the connection check. Restart the app and try again.');
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async (provider: string) => {
    setBusy(provider);
    try {
      const result = await api.keys.clear(provider);
      if (!result.ok) throw new Error('Could not clear key');
      setFeedback((prev) => ({ ...prev, [provider]: { ok: true, text: 'Disconnected.' } }));
      await load();
    } catch {
      setFeedback((prev) => ({ ...prev, [provider]: { ok: false, text: 'Could not disconnect. Try again.' } }));
    } finally {
      setBusy(null);
    }
  };

  const refreshGoogleModels = async () => {
    setBusy('gemini');
    try {
      const result = await api.keys.detect('gemini');
      setFeedback((prev) => ({ ...prev, gemini: { ok: result.ok, text: result.message } }));
      if (result.ok) await load();
    } catch {
      setFeedback((prev) => ({ ...prev, gemini: { ok: false, text: 'Could not refresh Google models. Try again.' } }));
    } finally {
      setBusy(null);
    }
  };

  const setOverride = async (task: keyof ModelRouting, offeringId: string) => {
    setRoutingBusy(true);
    try {
      const { settings } = await api.settings.get();
      const next = { ...settings.modelRouting };
      if (offeringId) next[task] = offeringId;
      else delete next[task];
      await api.settings.update({ modelRouting: next });
      await load();
    } catch {
      setMessage('Could not save the model selection. Try again.');
    } finally {
      setRoutingBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Cloud accounts"
        lede="Connect provider accounts, see what each provides, and choose which model serves each task."
      />
      {message && (
        <p role="status" className="mb-4 rounded-lg border border-border bg-white px-3 py-2 text-xs dark:border-border dark:bg-surface">
          {message}
        </p>
      )}

      <div className="studio-split">
      <div className="grid gap-3">
        {ACCOUNT_PROVIDERS.map((id) => {
          const provider = PROVIDERS.find((entry) => entry.id === id);
          if (!provider) return null;
          const meta = metas.find((entry) => entry.provider === id);
          const connected = Boolean(meta?.configured);
          const status = feedback[id];
          return (
            <Card key={id}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <CardTitle>{provider.label}</CardTitle>
                  <p className="mt-1 text-xs text-text-muted">{NOTES[id]}</p>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] ${
                    connected
                      ? 'bg-success/10 text-success dark:bg-success/10 dark:text-success'
                      : 'bg-surface-raised text-text-muted dark:bg-surface-raised dark:text-text-muted'
                  }`}
                  data-testid={`account-status-${id}`}
                >
                  {connected ? 'Connected' : 'Not connected'}
                </span>
              </div>
              <label className="mt-3 block text-[11px] uppercase tracking-wide text-text-muted">
                API key
                <input
                  type="password"
                  data-testid={`account-key-${id}`}
                  className={`${FIELD} mt-1`}
                  placeholder={provider.keyPlaceholder}
                  disabled={busy === id}
                  spellCheck={false}
                  autoComplete="off"
                  aria-describedby={status ? `account-message-${id}` : undefined}
                  value={drafts[id] ?? ''}
                  onChange={(event) => setDrafts((prev) => ({ ...prev, [id]: event.target.value }))}
                />
              </label>
              <p className="mt-1 text-[11px] text-text-muted">
                Format: {provider.keyPlaceholder}. {provider.hint}
              </p>
              {meta?.hint && <p className="mt-1 font-mono text-[11px] text-text-muted">Saved: {meta.hint}</p>}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button
                  data-testid={`account-connect-${id}`}
                  disabled={busy !== null}
                  onClick={() => void connect(id)}
                >
                  {busy === id ? 'Checking…' : 'Connect'}
                </Button>
                {connected && id === 'gemini' && (
                  <Button disabled={busy !== null} onClick={() => void refreshGoogleModels()}>
                    Refresh Google models
                  </Button>
                )}
                {connected && (
                  <Button variant="ghost" disabled={busy !== null} onClick={() => void disconnect(id)}>
                    Disconnect
                  </Button>
                )}
                {provider.docsUrl && (
                  <a
                    className="text-xs text-primary underline dark:text-primary"
                    href={provider.docsUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Get the key at {new URL(provider.docsUrl).hostname}
                  </a>
                )}
              </div>
              {status && (
                <p id={`account-message-${id}`} data-testid={`account-message-${id}`} role={status.ok ? 'status' : 'alert'}
                  className={`mt-3 text-xs ${status.ok ? 'text-text-muted' : 'text-danger'}`}>
                  {status.text}
                </p>
              )}
            </Card>
          );
        })}
      </div>

      <Card className="studio-pin">
        <div className="studio-section-header"><CardTitle>Model routing</CardTitle></div>
        <p className="mt-1 text-xs text-text-muted">
          Connect an account to select a model for each supported task. You can change a choice here or use a per-scene override.
        </p>
        <div className="mt-3 space-y-3">
          {TASKS.map((task) => {
            const route = catalog?.modelRouting?.[task.id];
            const offerings = route?.options ?? [];
            const chosen = offerings.find((offering) => offering.id === route?.selected);
            const googleVideo = task.id === 'video' && metas.some((meta) => meta.provider === 'gemini' && meta.configured);
            return (
              <div key={task.id} className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-[minmax(86px,.75fr)_minmax(0,1.5fr)]" data-testid={`model-picker-${task.id}`}>
                <div>
                  <p className="text-sm font-medium">{task.label}</p>
                  <p className="text-[11px] text-text-muted">{chosen ? (route?.selected === route?.automatic ? 'Automatic' : 'Manual') : 'No connected model'}</p>
                </div>
                <div>
                  <select
                    className={FIELD}
                    aria-label={`${task.label} model`}
                    value={route?.selected === route?.automatic ? '' : chosen?.id ?? ''}
                    onChange={(event) => void setOverride(task.id, event.target.value)}
                    disabled={routingBusy || offerings.length === 0}
                  >
                    <option value="">{chosen ? (route?.selected === route?.automatic ? chosen.label : 'Return to automatic') : 'No connected model'}</option>
                    {offerings.map((offering) => (
                      <option key={offering.id} value={offering.id}>
                        {offering.label} — {priceLabel(offering)}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[11px] text-text-muted">
                    {chosen
                      ? `${chosen.provider} · ${chosen.model} · ${priceLabel(chosen)}`
                      : googleVideo
                        ? 'Refresh Google models to check whether Gemini Omni is available for this key.'
                        : 'Connect an account that supports this task.'}
                  </p>
                  {googleVideo && (!chosen || chosen.model === 'gemini-omni-1.2-flash') && (
                    <a className="text-[11px] text-primary underline" href="https://aistudio.google.com/docs/pricing#gemini-omni-1.2-flash" target="_blank" rel="noreferrer">
                      Gemini Omni generation requires paid API access
                    </a>
                  )}
                  {offerings.length > 1 && <p className="text-[11px] text-text-muted">
                    Failover:{' '}
                    {offerings
                      .filter((offering) => offering.id !== chosen?.id)
                      .map((offering) => offering.label)
                      .join(' → ') || 'none connected'}
                  </p>}
                </div>
              </div>
            );
          })}
        </div>
      </Card>
      </div>
    </div>
  );
}

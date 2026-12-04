import { useEffect, useMemo, useState } from 'react';
import type { CatalogView, Offering, ProviderKind } from '../../shared/providers';
import type { SecretMeta } from '../../shared/types';
import { ACCOUNT_PROVIDERS, PROVIDERS } from '../../core/settings/providers';
import { formatUsd } from '../../core/providers/pricing';
import { getApi } from '../lib/bridge';
import { Card, CardTitle, PageHeader } from '../components/Page';
import Button from '../components/Button';

const FIELD =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';

const NOTES: Record<string, string> = {
  openrouter: 'One account for many text models and some image models. Best when you want a single key for AI writing.',
  gemini: 'Gemini text, image generation and TTS. Useful for script drafts, storyboards and narration.',
  higgsfield: 'Image and video generation credits. Use it for scene clips and picture-to-video work.',
  fal: 'Hosted image, video and audio endpoints. Often the best price for stills and short clips.',
  elevenlabs: 'Premium voices, narration and sound effects. Use it when voice quality matters most.',
};

const TASKS: Array<{ id: ProviderKind; label: string }> = [
  { id: 'llm', label: 'Script / AI text' },
  { id: 'image', label: 'Images' },
  { id: 'video', label: 'Video scenes' },
  { id: 'tts', label: 'Voice' },
  { id: 'music', label: 'Music' },
  { id: 'sfx', label: 'SFX' },
];

const OVERRIDE_KEY = 'lowend.model.overrides.v1';

function priceLabel(offering: Offering): string {
  const p = offering.pricing;
  if (p.unit === 'llm_tokens') {
    return `${formatUsd(p.inputPer1k ?? 0)}/1k in · ${formatUsd(p.outputPer1k ?? 0)}/1k out`;
  }
  return `${formatUsd(p.perUnit ?? 0)}/${p.unit.replace('_', ' ')}`;
}

function readOverrides(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(OVERRIDE_KEY) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

export default function AccountsPage() {
  const api = getApi();
  const [metas, setMetas] = useState<SecretMeta[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [catalog, setCatalog] = useState<CatalogView | null>(null);
  const [overrides, setOverrides] = useState<Record<string, string>>(readOverrides);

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
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const configured = useMemo(
    () => new Set((catalog?.configuredProviders ?? metas.filter((m) => m.configured).map((m) => m.provider))),
    [catalog, metas],
  );

  const connect = async (provider: string) => {
    const key = (drafts[provider] ?? '').trim();
    if (!key) {
      setMessage('Paste a key first.');
      return;
    }
    setBusy(provider);
    setMessage('');
    try {
      const saved = await api.keys.set(provider, key);
      if (!saved.ok) {
        setMessage(saved.error ?? 'Could not save the key.');
        return;
      }
      const test = await api.keys.test(provider);
      if (!test.ok) {
        await api.keys.clear(provider);
        setMessage(test.message);
        return;
      }
      setDrafts((prev) => ({ ...prev, [provider]: '' }));
      setMessage(test.message);
      await load();
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async (provider: string) => {
    await api.keys.clear(provider);
    await load();
    setMessage('Disconnected.');
  };

  const setOverride = (task: string, offeringId: string) => {
    const next = { ...overrides, [task]: offeringId };
    setOverrides(next);
    try {
      localStorage.setItem(OVERRIDE_KEY, JSON.stringify(next));
    } catch {
      /* optional draft persistence */
    }
  };

  const offeringsFor = (kind: ProviderKind): Offering[] =>
    catalog?.catalog.offerings.filter((offering) => offering.kind === kind) ?? [];

  return (
    <div>
      <PageHeader
        title="Cloud accounts"
        lede="Connect provider accounts, see what each provides, and choose which model serves each task."
      />
      {message && (
        <p role="status" className="mb-4 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
          {message}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {ACCOUNT_PROVIDERS.map((id) => {
          const provider = PROVIDERS.find((entry) => entry.id === id);
          if (!provider) return null;
          const meta = metas.find((entry) => entry.provider === id);
          const connected = Boolean(meta?.configured);
          return (
            <Card key={id}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <CardTitle>{provider.label}</CardTitle>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{NOTES[id]}</p>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] ${
                    connected
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
                      : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                  data-testid={`account-status-${id}`}
                >
                  {connected ? 'Connected' : 'Not connected'}
                </span>
              </div>
              <label className="mt-3 block text-[11px] uppercase tracking-wide text-slate-400">
                API key
                <input
                  type="password"
                  data-testid={`account-key-${id}`}
                  className={`${FIELD} mt-1`}
                  placeholder={provider.keyPlaceholder}
                  value={drafts[id] ?? ''}
                  onChange={(event) => setDrafts((prev) => ({ ...prev, [id]: event.target.value }))}
                />
              </label>
              <p className="mt-1 text-[11px] text-slate-400">
                Format: {provider.keyPlaceholder}. {provider.hint}
              </p>
              {meta?.hint && <p className="mt-1 font-mono text-[11px] text-slate-400">Saved: {meta.hint}</p>}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button
                  data-testid={`account-connect-${id}`}
                  disabled={busy === id}
                  onClick={() => void connect(id)}
                >
                  {busy === id ? 'Checking…' : 'Connect'}
                </Button>
                {connected && (
                  <Button variant="ghost" onClick={() => void disconnect(id)}>
                    Disconnect
                  </Button>
                )}
                {provider.docsUrl && (
                  <a
                    className="text-xs text-indigo-600 underline dark:text-indigo-300"
                    href={provider.docsUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Get the key at {new URL(provider.docsUrl).hostname}
                  </a>
                )}
              </div>
            </Card>
          );
        })}
      </div>

      <Card className="mt-6">
        <CardTitle>Pick the best model automatically</CardTitle>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          The first connected provider that supports the task is used automatically; the rest are
          failover. Per-scene image and voice overrides are available in Scene Edit.
        </p>
        <div className="mt-3 space-y-3">
          {TASKS.map((task) => {
            const offerings = offeringsFor(task.id);
            const connectedOffering = offerings.find((offering) => configured.has(offering.provider));
            const chosen =
              offerings.find((offering) => offering.id === overrides[task.id]) ?? connectedOffering ?? offerings[0];
            return (
              <div key={task.id} className="grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-[160px_1fr]" data-testid={`model-picker-${task.id}`}>
                <div>
                  <p className="text-sm font-medium">{task.label}</p>
                  <p className="text-[11px] text-slate-400">{connectedOffering ? 'Automatic' : 'No connected model'}</p>
                </div>
                <div>
                  <select
                    className={FIELD}
                    value={chosen?.id ?? ''}
                    onChange={(event) => setOverride(task.id, event.target.value)}
                    disabled={offerings.length === 0}
                  >
                    {offerings.map((offering) => (
                      <option key={offering.id} value={offering.id}>
                        {offering.label} — {priceLabel(offering)}
                        {configured.has(offering.provider) ? '' : ' (no key)'}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[11px] text-slate-400">
                    {chosen
                      ? `${chosen.provider} · ${chosen.model} · ${priceLabel(chosen)}`
                      : 'No model in the catalog for this task.'}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Failover:{' '}
                    {offerings
                      .filter((offering) => configured.has(offering.provider) && offering.id !== chosen?.id)
                      .map((offering) => offering.label)
                      .join(' → ') || 'none connected'}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}

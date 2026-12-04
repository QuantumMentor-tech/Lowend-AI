import { useEffect, useState } from 'react';
import { getApi } from '../lib/bridge';
import { Card, CardTitle } from '../components/Page';
import Button from '../components/Button';

const FIELD =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';

const PROVIDERS = [
  { id: 'pexels', label: 'Pexels', help: 'https://www.pexels.com/api/' },
  { id: 'pixabay', label: 'Pixabay', help: 'https://pixabay.com/api/docs/' },
] as const;

/** Stock API keys use safeStorage, never the settings JSON or exports. */
export default function StockKeysPanel() {
  const api = getApi();
  const [configured, setConfigured] = useState<Record<string, string>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');

  const load = async () => {
    try {
      const metas = await api.keys.list();
      setConfigured(
        Object.fromEntries(metas.filter((meta) => PROVIDERS.some((p) => p.id === meta.provider)).map((meta) => [meta.provider, meta.hint ?? 'Not configured'])),
      );
    } catch {
      setConfigured({});
    }
  };

  useEffect(() => {
    void load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (provider: string) => {
    const value = (drafts[provider] ?? '').trim();
    if (!value) return;
    const result = await api.keys.set(provider, value);
    setMessage(result.ok ? `${provider} key saved.` : 'Could not save that key.');
    if (result.ok) {
      setDrafts((prev) => ({ ...prev, [provider]: '' }));
      await load();
    }
  };

  const clear = async (provider: string) => {
    await api.keys.clear(provider);
    await load();
    setMessage(`${provider} key cleared.`);
  };

  return (
    <Card>
      <CardTitle>Stock footage</CardTitle>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        Pexels and Pixabay provide free stock photos. Keys are stored with safeStorage and are never
        included in exported settings.
      </p>
      {message && <p className="mt-2 text-xs text-indigo-600 dark:text-indigo-300">{message}</p>}
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        {PROVIDERS.map((provider) => (
          <div key={provider.id}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">{provider.label}</span>
              <a
                className="text-[11px] text-indigo-600 underline dark:text-indigo-300"
                href={provider.help}
                target="_blank"
                rel="noreferrer"
              >
                Get a key
              </a>
            </div>
            <input
              type="password"
              data-testid={`stock-key-${provider.id}`}
              className={`${FIELD} mt-1`}
              placeholder={configured[provider.id] ?? 'Not configured'}
              value={drafts[provider.id] ?? ''}
              onChange={(event) =>
                setDrafts((prev) => ({ ...prev, [provider.id]: event.target.value }))
              }
            />
            <div className="mt-2 flex gap-2">
              <Button variant="ghost" onClick={() => void save(provider.id)}>
                Save key
              </Button>
              {configured[provider.id] && (
                <Button variant="ghost" onClick={() => void clear(provider.id)}>
                  Clear
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}


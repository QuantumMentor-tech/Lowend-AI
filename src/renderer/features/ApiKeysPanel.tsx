import { useCallback, useEffect, useMemo, useState } from 'react';
import type { KeyTestResult, ProviderInfo, SecretMeta } from '../../shared/types';
import type { ModelDetection, VideoCapabilityRegistry } from '../../shared/providers';
import { getApi } from '../lib/bridge';
import { t } from '../i18n';
import { Card, CardTitle } from '../components/Page';
import Button from '../components/Button';

interface Draft {
  value: string;
  busy: boolean;
  message: { tone: 'ok' | 'error'; text: string } | null;
}

const EMPTY_DRAFT: Draft = { value: '', busy: false, message: null };

const GROUPS = [
  { id: 'llm', label: 'LLM' },
  { id: 'image', label: 'Image' },
  { id: 'video', label: 'Video' },
  { id: 'audio', label: 'Audio' },
  { id: 'stock', label: 'Stock' },
] as const;

export default function ApiKeysPanel({ safeStorage }: { safeStorage: boolean }) {
  const api = getApi();
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [metas, setMetas] = useState<Record<string, SecretMeta>>({});
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [detections, setDetections] = useState<Record<string, ModelDetection>>({});
  const [capabilities, setCapabilities] = useState<VideoCapabilityRegistry | null>(null);

  const load = useCallback(async () => {
    try {
      const [list, saved] = await Promise.all([api.keys.providers(), api.keys.list()]);
      setProviders(list);
      setMetas(Object.fromEntries(saved.map((m) => [m.provider, m])));
    } catch {
      setProviders([]);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void api.keys
      .capabilities()
      .then(setCapabilities)
      .catch(() => setCapabilities(null));
  }, [api]);

  const patchDraft = (provider: string, patch: Partial<Draft>) =>
    setDrafts((prev) => ({ ...prev, [provider]: { ...(prev[provider] ?? EMPTY_DRAFT), ...patch } }));

  const save = async (provider: string) => {
    const draft = drafts[provider] ?? EMPTY_DRAFT;
    patchDraft(provider, { busy: true, message: null });
    try {
      const result = await api.keys.set(provider, draft.value);
      if (result.ok) {
        let detection: ModelDetection | null = null;
        try {
          detection = await api.keys.detect(provider);
          if (detection) setDetections((prev) => ({ ...prev, [provider]: detection! }));
        } catch {
          detection = null;
        }
        patchDraft(provider, {
          value: '',
          busy: false,
          message: { tone: 'ok', text: t('keys.saved') },
        });
        await load();
      } else {
        patchDraft(provider, {
          busy: false,
          message: {
            tone: 'error',
            text: result.error === 'encryption-unavailable' ? t('keys.encryptionUnavailable') : t('keys.invalidKey'),
          },
        });
      }
    } catch {
      patchDraft(provider, { busy: false, message: { tone: 'error', text: t('settings.saveFailed') } });
    }
  };

  const clear = async (provider: string) => {
    patchDraft(provider, { busy: true, message: null });
    await api.keys.clear(provider);
    await load();
    patchDraft(provider, { value: '', busy: false, message: { tone: 'ok', text: t('keys.cleared') } });
  };

  const test = async (provider: string) => {
    patchDraft(provider, { busy: true, message: { tone: 'ok', text: t('keys.testing') } });
    let result: KeyTestResult;
    try {
      result = await api.keys.test(provider);
    } catch {
      result = { ok: false, message: t('keys.testFailed'), latencyMs: 0 };
    }
    patchDraft(provider, {
      busy: false,
      message: {
        tone: result.ok ? 'ok' : 'error',
        text: result.ok
          ? t('keys.testOk', { ms: result.latencyMs })
          : result.code === 'missing-key'
            ? result.message
            : result.code === 'encryption-unavailable'
              ? t('keys.encryptionUnavailable')
              : result.message || t('keys.testFailed'),
      },
    });
  };

  const rows = useMemo(() => {
    const out: ({ heading: string } | ProviderInfo)[] = [];
    for (const group of GROUPS) {
      const list = providers.filter((provider) => (provider.category ?? 'llm') === group.id);
      if (list.length === 0) continue;
      out.push({ heading: group.label });
      out.push(...list);
    }
    return out;
  }, [providers]);

  return (
    <Card>
      <CardTitle>{t('keys.title')}</CardTitle>
      <p className="mt-1 max-w-3xl text-sm text-text-muted">{t('keys.lede')}</p>
      {!safeStorage && (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning dark:bg-warning/10 dark:text-warning"
        >
          {t('keys.encryptionUnavailable')}
        </p>
      )}
      <p className="mt-2 text-[11px] text-text-muted">{t('keys.connectionNotice')}</p>

      <ul className="mt-4 divide-y divide-border dark:divide-border">
        {rows.map((row) => {
          if ('heading' in row) {
            return (
              <li key={`group-${row.heading}`} className="pt-4 pb-1">
                <h3 className="text-caption font-semibold uppercase tracking-wide text-text-muted">{row.heading}</h3>
              </li>
            );
          }
          const provider = row;
          const meta = metas[provider.id];
          const draft = drafts[provider.id] ?? EMPTY_DRAFT;
          const detection = detections[provider.id];
          const configured = Boolean(meta?.configured);
          return (
            <li key={provider.id} className="py-4" data-testid={`provider-${provider.id}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium">{provider.label}</span>
                <span
                  data-testid={`provider-status-${provider.id}`}
                  className={
                    configured
                      ? 'rounded-full bg-success/10 px-2 py-0.5 text-[11px] font-medium text-success dark:bg-success/10 dark:text-success'
                      : 'rounded-full bg-surface-raised px-2 py-0.5 text-[11px] text-text-muted dark:bg-surface-raised dark:text-text-muted'
                  }
                >
                  {configured ? t('keys.statusSaved', { hint: meta?.hint ?? '' }) : t('keys.statusMissing')}
                </span>
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  data-testid={`key-input-${provider.id}`}
                  aria-label={t('keys.inputLabel', { provider: provider.label })}
                  placeholder={provider.keyPlaceholder}
                  value={draft.value}
                  onChange={(e) => patchDraft(provider.id, { value: e.target.value, message: null })}
                  className="min-w-64 flex-1 rounded-lg border border-border bg-white px-3 py-1.5 font-mono text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/30 dark:border-border dark:bg-surface dark:text-text"
                />
                <Button
                  variant="primary"
                  data-testid={`key-save-${provider.id}`}
                  onClick={() => void save(provider.id)}
                  disabled={draft.busy || draft.value.trim().length === 0 || !safeStorage}
                >
                  {t('keys.save')}
                </Button>
                <Button
                  data-testid={`key-test-${provider.id}`}
                  onClick={() => void test(provider.id)}
                  disabled={draft.busy || !configured}
                >
                  {t('common.test')}
                </Button>
                <Button
                  variant="danger"
                  data-testid={`key-clear-${provider.id}`}
                  onClick={() => void clear(provider.id)}
                  disabled={draft.busy || !configured}
                >
                  {t('keys.clear')}
                </Button>
              </div>

              {draft.message && (
                <p
                  role="status"
                  data-testid={`key-message-${provider.id}`}
                  className={
                    draft.message.tone === 'ok'
                      ? 'mt-2 text-xs text-success dark:text-success'
                      : 'mt-2 text-xs text-danger dark:text-danger'
                  }
                >
                  {draft.message.text}
                </p>
              )}

              {detection && (
                <p data-testid={`key-detection-${provider.id}`} className="mt-2 text-[11px] text-text-muted">
                  {detection.message}
                  {detection.fetchedAt ? ` Fetched ${new Date(detection.fetchedAt).toLocaleString()}.` : ''}
                </p>
              )}

              {detection && detection.source === 'endpoint' && detection.models.length > 0 && (
                <div data-testid={`key-models-${provider.id}`} className="mt-2 text-[11px] text-text-muted">
                  <div className="mt-1 flex flex-wrap gap-1">
                    {detection.models.slice(0, 12).map((model) => (
                      <span key={model} className="rounded bg-surface-raised px-1.5 py-0.5 font-mono">
                        {model}
                      </span>
                    ))}
                    {detection.models.length > 12 && <span>+{detection.models.length - 12} more</span>}
                  </div>
                  <label className="mt-1 block">
                    <span className="sr-only">Model</span>
                    <select
                      data-testid={`key-model-select-${provider.id}`}
                      className="rounded-lg border border-border bg-surface px-1.5 py-1 font-mono text-[11px]"
                      defaultValue={detection.models[0]}
                      aria-label={`${provider.label} model`}
                    >
                      {detection.models.map((model) => (
                        <option key={model} value={model}>
                          {model}
                        </option>
                      ))}
                    </select>
                  </label>
                  {detection.blocked.length > 0 && (
                    <p className="mt-1 text-warning">
                      {detection.blocked.length} Sora/Videos model{detection.blocked.length === 1 ? '' : 's'} hidden.
                    </p>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {capabilities && capabilities.models.length > 0 && (
        <section className="mt-4 border-t border-border pt-3" data-testid="vault-capabilities">
          <h3 className="text-caption font-semibold uppercase tracking-wide text-text-muted">
            Verified video capabilities
          </h3>
          <ul className="mt-2 grid gap-1.5">
            {capabilities.models.map((model) => (
              <li key={model.id} className="rounded-lg border border-border px-2.5 py-1.5 text-[11px]">
                <span className="font-medium">{model.label}</span>
                <span className="ml-2 rounded bg-surface-raised px-1.5 py-0.5">{model.status}</span>
                <span className="ml-2 text-text-muted">
                  verified {model.verifiedOn ?? 'unknown'}
                </span>
                <div className="mt-1 flex flex-wrap gap-2 text-text-muted">
                  {model.sources.map((source) => (
                    <a key={source} href={source} target="_blank" rel="noreferrer" className="underline">
                      source
                    </a>
                  ))}
                  {model.notes && <span>{model.notes}</span>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="mt-2 text-[11px] text-text-muted">{t('keys.neverShown')}</p>
    </Card>
  );
}

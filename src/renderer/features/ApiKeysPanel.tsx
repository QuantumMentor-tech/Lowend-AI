import { useCallback, useEffect, useState } from 'react';
import type { KeyTestResult, ProviderInfo, SecretMeta } from '../../shared/types';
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

export default function ApiKeysPanel({ safeStorage }: { safeStorage: boolean }) {
  const api = getApi();
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [metas, setMetas] = useState<Record<string, SecretMeta>>({});
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});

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

  const patchDraft = (provider: string, patch: Partial<Draft>) =>
    setDrafts((prev) => ({ ...prev, [provider]: { ...(prev[provider] ?? EMPTY_DRAFT), ...patch } }));

  const save = async (provider: string) => {
    const draft = drafts[provider] ?? EMPTY_DRAFT;
    patchDraft(provider, { busy: true, message: null });
    try {
      const result = await api.keys.set(provider, draft.value);
      if (result.ok) {
        patchDraft(provider, { value: '', busy: false, message: { tone: 'ok', text: t('keys.saved') } });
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

  return (
    <Card>
      <CardTitle>{t('keys.title')}</CardTitle>
      <p className="mt-1 max-w-3xl text-sm text-slate-500 dark:text-slate-400">{t('keys.lede')}</p>
      {!safeStorage && (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:bg-amber-500/10 dark:text-amber-300"
        >
          {t('keys.encryptionUnavailable')}
        </p>
      )}
      <p className="mt-2 text-[11px] text-slate-400 dark:text-slate-500">{t('keys.stubNotice')}</p>

      <ul className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
        {providers.map((provider) => {
          const meta = metas[provider.id];
          const draft = drafts[provider.id] ?? EMPTY_DRAFT;
          const configured = Boolean(meta?.configured);
          return (
            <li key={provider.id} className="py-4" data-testid={`provider-${provider.id}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium">{provider.label}</span>
                <span
                  data-testid={`provider-status-${provider.id}`}
                  className={
                    configured
                      ? 'rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
                      : 'rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500 dark:bg-slate-800 dark:text-slate-400'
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
                  className="min-w-64 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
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
                      ? 'mt-2 text-xs text-emerald-600 dark:text-emerald-300'
                      : 'mt-2 text-xs text-rose-600 dark:text-rose-300'
                  }
                >
                  {draft.message.text}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[11px] text-slate-400 dark:text-slate-500">{t('keys.neverShown')}</p>
    </Card>
  );
}

import type { Language, Theme } from '../../shared/types';
import { LANGUAGES, THEMES } from '../../shared/types';
import { t } from '../i18n';
import type { SettingsController } from '../hooks/useSettings';
import { Card, CardTitle, PageHeader } from '../components/Page';
import Button from '../components/Button';
import { Icon } from '../components/Icon';
import ApiKeysPanel from '../features/ApiKeysPanel';
import CostLedgerPanel from '../features/ai/CostLedgerPanel';
import RenderSettingsPanel from '../features/render/RenderSettingsPanel';
import StoragePanel from '../features/storage/StoragePanel';
import { DEFAULT_RENDER } from '../../core/settings/schema';

export default function SettingsPage({ controller }: { controller: SettingsController }) {
  const { state, update, chooseOutputDir, openOutputDir } = controller;
  const settings = state?.settings;
  const theme: Theme = settings?.theme ?? 'dark';
  const language: Language = settings?.language ?? 'en';
  const render = settings?.render ?? DEFAULT_RENDER;

  return (
    <div>
      <PageHeader title={t('settings.title')} lede={t('settings.lede')} />

      <div className="grid gap-4">
        <Card>
          <CardTitle>{t('settings.appearance')}</CardTitle>
          <div className="mt-3 flex flex-wrap items-start gap-8">
            <div>
              <div className="mb-1.5 text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
                {t('settings.theme')}
              </div>
              <div
                className="inline-flex rounded-lg border border-slate-300 p-1 dark:border-slate-700"
                role="group"
                aria-label={t('settings.theme')}
              >
                {THEMES.map((option) => (
                  <button
                    key={option}
                    type="button"
                    data-testid={`theme-${option}`}
                    aria-pressed={theme === option}
                    onClick={() => void update({ theme: option })}
                    className={[
                      'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors',
                      theme === option
                        ? 'bg-indigo-500 text-white shadow-sm'
                        : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
                    ].join(' ')}
                  >
                    <Icon name={option === 'dark' ? 'moon' : 'sun'} className="h-4 w-4" />
                    {t(`settings.theme.${option}`)}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
                {t('settings.language')}
              </div>
              <select
                data-testid="language-select"
                aria-label={t('settings.language')}
                value={language}
                onChange={(e) => void update({ language: e.target.value as Language })}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {LANGUAGES.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">{t('settings.languageHint')}</p>
            </div>
          </div>
        </Card>

        <Card>
          <CardTitle>{t('settings.storage')}</CardTitle>
          <div className="mt-3">
            <div className="mb-1.5 text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
              {t('settings.outputFolder')}
            </div>
            <p
              data-testid="output-dir"
              className="break-all rounded-lg bg-slate-50 px-3 py-2 font-mono text-xs text-slate-600 dark:bg-slate-950 dark:text-slate-300"
            >
              {settings?.outputDir ?? '—'}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button data-testid="choose-output-dir" onClick={() => void chooseOutputDir()}>
                <Icon name="folder" className="h-4 w-4" />
                {t('settings.chooseFolder')}
              </Button>
              <Button variant="ghost" onClick={() => void openOutputDir()}>
                <Icon name="folder" className="h-4 w-4" />
                {t('settings.openFolder')}
              </Button>
            </div>
          </div>
        </Card>

        <ApiKeysPanel safeStorage={state?.capabilities.safeStorage ?? false} />

        <RenderSettingsPanel settings={render} onUpdate={(patch) => void update({ render: { ...render, ...patch } })} />

        <StoragePanel />

        <CostLedgerPanel />
      </div>
    </div>
  );
}

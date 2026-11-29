import type { SettingsState } from '../../shared/types';
import { t } from '../i18n';
import { Card, CardTitle, KeyValue, PageHeader } from '../components/Page';
import DemoJobPanel from '../features/DemoJobPanel';

export default function SetupPage({ state }: { state: SettingsState | null }) {
  const caps = state?.capabilities;
  const settings = state?.settings;

  return (
    <div>
      <PageHeader title={t('setup.title')} lede={t('setup.lede')} />

      <div className="mt-4">
        <Card>
          <CardTitle>{t('setup.dataLayout')}</CardTitle>
          <dl className="mt-2 grid grid-cols-1 gap-x-6 lg:grid-cols-2">
            <KeyValue label={t('setup.dataDir')} value={caps?.paths?.dataDir ?? '—'} mono />
            <KeyValue label={t('setup.cacheDir')} value={caps?.paths?.cacheDir ?? '—'} mono />
            <KeyValue label={t('setup.modelsDir')} value={caps?.paths?.modelsDir ?? '—'} mono />
            <KeyValue label={t('setup.toolsDir')} value={caps?.paths?.toolsDir ?? '—'} mono />
            <KeyValue label={t('setup.enginesDir')} value={caps?.paths?.enginesDir ?? '—'} mono />
            <KeyValue label={t('setup.runtimeDir')} value={caps?.paths?.runtimeDir ?? '—'} mono />
          </dl>
          <p className="mt-3 text-xs leading-5 text-slate-400 dark:text-slate-500">{t('setup.dataLayoutHint')}</p>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>{t('setup.versions')}</CardTitle>
          <dl className="mt-2 grid grid-cols-2 gap-x-6">
            <KeyValue label="App" value={caps?.versions.app ?? '—'} />
            <KeyValue label="Electron" value={caps?.versions.electron ?? '—'} />
            <KeyValue label="Node" value={caps?.versions.node ?? '—'} />
            <KeyValue label="Chromium" value={caps?.versions.chrome ?? '—'} />
            <KeyValue label="SQLite" value={caps?.versions.sqlite ?? '—'} />
            <KeyValue label="Platform" value={caps?.platform ?? '—'} />
          </dl>
        </Card>

        <Card>
          <CardTitle>{t('setup.paths')}</CardTitle>
          <dl className="mt-2">
            <KeyValue label={t('setup.outputDir')} value={settings?.outputDir ?? '—'} mono />
            <KeyValue label={t('setup.dbPath')} value={caps?.dbPath ?? '—'} mono />
            <KeyValue label={t('setup.userData')} value={caps?.userDataPath ?? '—'} mono />
            <KeyValue label={t('setup.logs')} value={caps?.logsPath ?? '—'} mono />
          </dl>
        </Card>
      </div>

      <div className="mt-4">
        <DemoJobPanel />
      </div>

      <p className="mt-3 text-xs leading-5 text-slate-400 dark:text-slate-500">{t('setup.workerHint')}</p>
    </div>
  );
}

import type { SettingsState } from '../../shared/types';
import { t } from '../i18n';
import { Card, CardTitle, KeyValue, PageHeader } from '../components/Page';
import DemoJobPanel from '../features/DemoJobPanel';

export default function SetupPage({ state }: { state: SettingsState | null }) {
  const caps = state?.capabilities;
  const settings = state?.settings;
  const paths = caps?.paths;

  return (
    <div>
      <PageHeader title={t('setup.title')} lede={t('setup.lede')} />

      <div className="mt-4">
        <Card>
          <CardTitle>{t('setup.dataLayout')}</CardTitle>
          <dl className="mt-2 grid grid-cols-1 gap-x-6 lg:grid-cols-2">
            <KeyValue label={t('setup.dataRoot')} value={paths?.dataRoot ?? '—'} mono />
            <KeyValue label={t('setup.appRoot')} value={paths?.appRoot ?? '—'} mono />
            <KeyValue label={t('setup.configDir')} value={paths?.configDir ?? '—'} mono />
            <KeyValue label={t('setup.projectsDir')} value={paths?.projectsDir ?? '—'} mono />
            <KeyValue label={t('setup.modelsDir')} value={paths?.modelsDir ?? '—'} mono />
            <KeyValue label={t('setup.toolsDir')} value={paths?.toolsDir ?? '—'} mono />
            <KeyValue label={t('setup.enginesDir')} value={paths?.enginesDir ?? '—'} mono />
            <KeyValue label={t('setup.workflowsDir')} value={paths?.workflowsDir ?? '—'} mono />
            <KeyValue label={t('setup.cacheDir')} value={paths?.cacheDir ?? '—'} mono />
            <KeyValue label={t('setup.downloadsDir')} value={paths?.downloadsDir ?? '—'} mono />
            <KeyValue label={t('setup.logsDir')} value={paths?.logsDir ?? '—'} mono />
            <KeyValue label={t('setup.portable')} value={caps ? (caps.portable ? 'on' : 'off') : '—'} />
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
            <KeyValue label={t('setup.dbPath')} value={paths?.dbPath ?? '—'} mono />
            <KeyValue label={t('setup.configPath')} value={paths?.configPath ?? '—'} mono />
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

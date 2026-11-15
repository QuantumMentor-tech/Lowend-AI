import { t } from '../i18n';
import { PageHeader } from '../components/Page';
import CreateView from '../features/script/CreateView';
import StoryboardView from '../features/script/StoryboardView';
import type { ScriptWorkspace, WorkspaceView } from '../features/script/useScriptWorkspace';

const TABS: { id: WorkspaceView; labelKey: string; testId: string }[] = [
  { id: 'create', labelKey: 'workspace.createTab', testId: 'tab-create' },
  { id: 'board', labelKey: 'workspace.boardTab', testId: 'tab-board' },
];

export default function NewVideoPage({ workspace }: { workspace: ScriptWorkspace }) {
  return (
    <div>
      <PageHeader title={t('page.newVideo.title')} lede={t('page.newVideo.lede')} />

      <div
        role="tablist"
        aria-label={t('workspace.tabs')}
        className="mb-4 inline-flex rounded-lg border border-slate-300 p-1 dark:border-slate-700"
      >
        {TABS.map((tab) => {
          const active = workspace.view === tab.id;
          const disabled = tab.id === 'board' && !workspace.hasScenes;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              disabled={disabled}
              data-testid={tab.testId}
              onClick={() => workspace.setView(tab.id)}
              className={[
                'rounded-md px-3 py-1.5 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                active
                  ? 'bg-indigo-500 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
              ].join(' ')}
            >
              {t(tab.labelKey)}
            </button>
          );
        })}
      </div>

      {workspace.view === 'create' ? <CreateView workspace={workspace} /> : <StoryboardView workspace={workspace} />}
    </div>
  );
}

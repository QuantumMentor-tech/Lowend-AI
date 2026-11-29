import { t } from '../i18n';
import { PageHeader } from '../components/Page';
import FlowRail from '../components/FlowRail';
import type { FlowStage } from '../lib/flow';
import CreateView from '../features/script/CreateView';
import StoryboardView from '../features/script/StoryboardView';
import LookPanel from '../features/look/LookPanel';
import MusicPanel from '../features/music/MusicPanel';
import SceneEditor from '../features/build/SceneEditor';
import RenderPanel from '../features/render/RenderPanel';
import FormatTools from '../features/formats/FormatTools';
import RhymePanel from '../features/formats/RhymePanel';
import HookPanel from '../features/hooks/HookPanel';
import type { ScriptWorkspace, WorkspaceView } from '../features/script/useScriptWorkspace';
import type { PageId } from '../lib/pages';
import { useJobs } from '../hooks/useJobs';
import { projectLock } from '../../core/jobs/lock';

const TABS: { id: WorkspaceView; labelKey: string; testId: string }[] = [
  { id: 'create', labelKey: 'workspace.createTab', testId: 'tab-create' },
  { id: 'board', labelKey: 'workspace.boardTab', testId: 'tab-board' },
  { id: 'look', labelKey: 'look.tab', testId: 'tab-look' },
  { id: 'music', labelKey: 'workspace.musicTab', testId: 'tab-music' },
  { id: 'build', labelKey: 'workspace.buildTab', testId: 'tab-build' },
];

/** The stage the workspace tab is showing, for the rail's highlight. */
const STAGE_OF: Partial<Record<WorkspaceView, FlowStage>> = {
  create: 'script',
  board: 'storyboard',
  look: 'look',
  music: 'music',
  build: 'build',
};

export default function NewVideoPage({
  workspace,
  onNavigate,
}: {
  workspace: ScriptWorkspace;
  onNavigate?(page: PageId): void;
}) {
  const { jobs } = useJobs();
  const lock = projectLock(jobs, workspace.projectId);
  const scenes = workspace.project.scenes;
  const blocked: Partial<Record<FlowStage, string>> = workspace.hasScenes
    ? {}
    : { storyboard: t('flow.needScenes'), music: t('flow.needScenes'), build: t('flow.needScenes') };

  const goToStage = (stage: FlowStage) => {
    switch (stage) {
      case 'voice':
        onNavigate?.('voice');
        return;
      case 'cast':
      case 'places':
        onNavigate?.('cast');
        return;
      case 'script':
        workspace.setView('create');
        return;
      case 'look':
        workspace.setView('look');
        return;
      case 'storyboard':
        if (workspace.hasScenes) workspace.setView('board');
        return;
      case 'music':
        if (workspace.hasScenes) workspace.setView('music');
        return;
      case 'build':
        if (workspace.hasScenes) workspace.setView('build');
        return;
    }
  };

  return (
    <div>
      <PageHeader title={t('page.newVideo.title')} lede={t('page.newVideo.lede')} />

      <FlowRail current={STAGE_OF[workspace.view] ?? null} blocked={blocked} onStage={goToStage} />

      <div
        role="tablist"
        aria-label={t('workspace.tabs')}
        className="mb-4 inline-flex flex-wrap rounded-lg border border-slate-300 p-1 dark:border-slate-700"
      >
        {TABS.map((tab) => {
          const active = workspace.view === tab.id;
          const disabled = (tab.id === 'board' || tab.id === 'music' || tab.id === 'build') && !workspace.hasScenes;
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

      {workspace.view === 'create' && (
        <div className="grid gap-4">
          <CreateView workspace={workspace} />
          {workspace.form.mode === 'rhyme' && (
            <RhymePanel
              projectId={workspace.projectId}
              lyrics={workspace.lyrics}
              linesPerPicture={workspace.linesPerPicture}
              settings={workspace.rhymeSettings}
              onLyrics={workspace.setLyrics}
              onLinesPerPicture={workspace.setLinesPerPicture}
              onSettings={workspace.setRhymeSettings}
              onBuild={(scenes, title) => workspace.loadScenes(scenes, title)}
            />
          )}
          <HookPanel script={workspace.form.script} title={workspace.form.title} />
        </div>
      )}

      {workspace.view === 'board' && <StoryboardView workspace={workspace} />}

      {workspace.view === 'look' && (
        <LookPanel
          projectId={workspace.projectId}
          look={workspace.look}
          onChange={workspace.setLook}
          myStyleId={workspace.myStyleId}
          onMyStyle={workspace.setMyStyle}
        />
      )}

      {workspace.view === 'music' && (
        <MusicPanel projectId={workspace.projectId} scenes={scenes} locked={lock.locked} />
      )}

      {workspace.view === 'build' && (
        <div className="grid gap-4">
          <SceneEditor projectId={workspace.projectId} scenes={scenes} onChange={workspace.setScenes} jobs={jobs} />
          <RenderPanel workspace={workspace} />
          <FormatTools
            projectId={workspace.projectId}
            title={workspace.project.title}
            thumbnail={workspace.project.thumbnail}
            scenes={scenes}
            onBuild={(next, title) => workspace.loadScenes(next, title)}
          />
        </div>
      )}
    </div>
  );
}

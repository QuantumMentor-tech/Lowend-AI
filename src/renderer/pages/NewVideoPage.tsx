import { useEffect, useMemo, useState } from 'react';
import { t } from '../i18n';
import { getApi } from '../lib/bridge';
import { PageHeader } from '../components/Page';
import { Dialog, Button } from '../design-system';
import CreateView from '../features/script/CreateView';
import StoryboardView from '../features/script/StoryboardView';
import LookPanel from '../features/look/LookPanel';
import MusicPanel from '../features/music/MusicPanel';
import SceneEditor from '../features/build/SceneEditor';
import RenderPanel from '../features/render/RenderPanel';
import FormatTools from '../features/formats/FormatTools';
import RhymePanel from '../features/formats/RhymePanel';
import HookPanel from '../features/hooks/HookPanel';
import StageStepper from '../features/script/StageStepper';
import StudioStageBar from '../features/studio/StudioStageBar';
import VoiceStudioPage from './VoiceStudioPage';
import CharactersPage from './CharactersPage';
import type { SettingsController } from '../hooks/useSettings';
import type { PageId } from '../lib/pages';
import type { ScriptWorkspace, WorkspaceView } from '../features/script/useScriptWorkspace';
import { useJobs } from '../hooks/useJobs';
import { projectLock } from '../../core/jobs/lock';
import { getStageStatus, type FlowStage } from '../../core/flow/status';

const VIEW_STAGE: Record<WorkspaceView, FlowStage> = {
  create: 'script',
  voice: 'voice',
  cast: 'cast',
  places: 'places',
  board: 'storyboard',
  look: 'look',
  music: 'music',
  build: 'build',
};

const STAGE_VIEW: Partial<Record<FlowStage, WorkspaceView>> = {
  script: 'create',
  voice: 'voice',
  cast: 'cast',
  places: 'places',
  look: 'look',
  storyboard: 'board',
  music: 'music',
  build: 'build',
};

export default function NewVideoPage({
  workspace,
  controller,
  onNavigate,
}: {
  workspace: ScriptWorkspace;
  controller: SettingsController;
  onNavigate?(page: PageId): void;
}) {
  const { jobs } = useJobs();
  const lock = projectLock(jobs, workspace.projectId);
  const scenes = workspace.project.scenes;
  const [locked, setLocked] = useState<FlowStage | null>(null);
  const [picturesReady, setPicturesReady] = useState(0);
  const [musicConfigured, setMusicConfigured] = useState(false);

  useEffect(() => {
    let current = true;
    setMusicConfigured(false);
    void getApi().music.state(workspace.projectId).then((saved) => {
      if (!current || !saved) return;
      const ids = new Set(saved.library.tracks.filter((track) => track.available).map((track) => track.id));
      setMusicConfigured((saved.plan.settings.musicEnabled && saved.plan.chapters.some((item) => item.trackId && ids.has(item.trackId))) ||
        (saved.plan.settings.sfxEnabled && saved.plan.sfx.some((item) => item.enabled !== false && item.trackId && ids.has(item.trackId))));
    }).catch(() => undefined);
    return () => { current = false; };
  }, [workspace.projectId]);

  const statuses = useMemo(
    () =>
      getStageStatus({
        script: workspace.form.script,
        scenes: scenes.length,
        cast: workspace.project.cast.length,
        places: workspace.project.places.length,
        voice: null,
        voiceEngineAvailable: true,
        lookConfigured: Boolean(workspace.myStyleId),
        musicConfigured,
        picturesReady,
        picturesTotal: Math.max(1, scenes.length),
      }),
    [workspace.form.script, scenes.length, workspace.project.cast.length, workspace.project.places.length, workspace.myStyleId, picturesReady, musicConfigured],
  );

  const current = VIEW_STAGE[workspace.view];

  useEffect(() => {
    // Studio titles store their own stage, so a stale last-visited value must not
    // override the resumed point.
    if (workspace.studioId) return;
    const key = `lowend.flowStage.${workspace.projectId}`;
    try {
      const saved = localStorage.getItem(key) as FlowStage | null;
      const view = saved ? STAGE_VIEW[saved] : null;
      if (view) workspace.setView(view);
    } catch {
      /* optional restore */
    }
    // Restore once per project.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void getApi()
      .visuals.assets(workspace.projectId)
      .then((assets) => setPicturesReady(new Set(assets.map((asset) => asset.sceneIdx)).size))
      .catch(() => setPicturesReady(0));
  }, [workspace.projectId, scenes.length]);

  const remember = (stage: FlowStage) => {
    try {
      localStorage.setItem(`lowend.flowStage.${workspace.projectId}`, stage);
    } catch {
      /* optional */
    }
  };

  const openStage = (stage: FlowStage) => {
    remember(stage);
    if (statuses[stage].status === 'locked') {
      setLocked(stage);
      return;
    }
    const view = STAGE_VIEW[stage];
    if (view) workspace.setView(view);
  };

  return (
    <div>
      <PageHeader title={t('page.newVideo.title')} lede={t('page.newVideo.lede')} />

      <StageStepper current={current} statuses={statuses} savedAt={null} autosave={Boolean(workspace.studioId)} onStage={openStage} />
      <StudioStageBar workspace={workspace} onOpenLibrary={() => onNavigate?.('projects')} />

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
              onBuild={(next, title) => workspace.loadScenes(next, title)}
            />
          )}
          <HookPanel script={workspace.form.script} title={workspace.form.title} />
        </div>
      )}

      {workspace.view === 'voice' && <VoiceStudioPage workspace={workspace} controller={controller} />}
      {(workspace.view === 'cast' || workspace.view === 'places') && <CharactersPage workspace={workspace} />}
      {workspace.view === 'board' && <StoryboardView workspace={workspace} onNavigate={onNavigate} />}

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
        <MusicPanel projectId={workspace.projectId} scenes={scenes} locked={lock.locked} onSavedChange={setMusicConfigured} />
      )}

      {workspace.view === 'build' && (
        <div className="grid gap-4">
          <RenderPanel
            workspace={workspace}
            settings={controller.state?.settings ?? null}
            onOpenScene={(idx) => {
              workspace.setFocusScene(idx);
              workspace.setView('board');
            }}
            onFix={(target) => {
              if (target === 'script') workspace.setView('create');
              else if (target === 'voice') workspace.setView('voice');
              else if (target === 'visuals') workspace.setView('board');
              else onNavigate?.(target === 'models' ? 'models' : 'settings');
            }}
          />
          <SceneEditor projectId={workspace.projectId} scenes={scenes} onChange={workspace.setScenes} jobs={jobs} />
          <FormatTools
            projectId={workspace.projectId}
            title={workspace.project.title}
            thumbnail={workspace.project.thumbnail}
            scenes={scenes}
            onBuild={(next, title) => workspace.loadScenes(next, title)}
          />
        </div>
      )}

      <Dialog
        open={locked !== null}
        onClose={() => setLocked(null)}
        title="Do these first"
        footer={<Button variant="primary" onClick={() => setLocked(null)}>Close</Button>}
      >
        {locked && (
          <div className="space-y-3">
            <p>{statuses[locked].summary}</p>
            {statuses[locked].requirements.map((requirement) => (
              <Button
                key={requirement.stage}
                variant="secondary"
                onClick={() => {
                  setLocked(null);
                  openStage(requirement.stage);
                }}
              >
                {requirement.label}
              </Button>
            ))}
          </div>
        )}
      </Dialog>
    </div>
  );
}

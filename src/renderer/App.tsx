import { useEffect, useRef, useState } from 'react';
import Sidebar from './components/Sidebar';
import SetupPills from './components/SetupPills';
import FeedbackDialog from './components/FeedbackDialog';
import ReleaseNotesDialog from './components/ReleaseNotesDialog';
import HowToUsePage from './pages/HowToUsePage';
import NewVideoPage from './pages/NewVideoPage';
import ProjectsPage from './pages/ProjectsPage';
import SeasonsPage from './pages/SeasonsPage';
import SettingsPage from './pages/SettingsPage';
import SetupPage from './pages/SetupPage';
import VoiceStudioPage from './pages/VoiceStudioPage';
import CharactersPage from './pages/CharactersPage';
import BatchPage from './pages/BatchPage';
import ModelsPage from './pages/ModelsPage';
import AccountsPage from './pages/AccountsPage';
import LedgerPage from './pages/LedgerPage';
import ProPage from './pages/ProPage';
import ConsistencyLibraryPage from './pages/ConsistencyLibraryPage';
import CameraLibraryPage from './pages/CameraLibraryPage';
import NovelLibraryPage from './pages/NovelLibraryPage';
import ScreeningRoomPage from './pages/ScreeningRoomPage';
import DevUIKitPage from './pages/DevUIKitPage';
import DevEvalPage from './pages/DevEvalPage';
import FirstRunDialog from './features/storage/FirstRunDialog';
import { useSettings } from './hooks/useSettings';
import { useWorkerStatus } from './hooks/useWorkerStatus';
import { useEngineStatus } from './hooks/useEngineStatus';
import { useSetupStatus } from './hooks/useSetupStatus';
import { useScriptWorkspace } from './features/script/useScriptWorkspace';
import { setLocale, t, useLocale } from './i18n';
import { isPageId, type PageId } from './lib/pages';
import { getApi } from './lib/bridge';

const PAGE_LABEL: Record<PageId, string> = {
  'new-video': 'nav.newVideo',
  projects: 'nav.projects',
  seasons: 'nav.seasons',
  cast: 'nav.characters',
  consistency: 'nav.consistency',
  camera: 'nav.camera',
  novels: 'nav.novels',
  screening: 'nav.screening',
  voice: 'nav.voiceStudio',
  models: 'nav.models',
  accounts: 'nav.accounts',
  ledger: 'nav.ledger',
  pro: 'nav.pro',
  setup: 'nav.setup',
  settings: 'nav.settings',
  'how-to-use': 'nav.howToUse',
  batch: 'nav.batch',
};

const RELATED_PAGES: readonly (readonly PageId[])[] = [
  ['projects', 'seasons', 'batch'],
  ['consistency', 'camera', 'novels'],
  ['models', 'setup', 'accounts', 'ledger'],
  ['settings', 'pro', 'how-to-use'],
];

export default function App() {
  useLocale();
  const api = getApi();
  const controller = useSettings();
  const worker = useWorkerStatus();
  const engines = useEngineStatus();
  const setup = useSetupStatus();
  const workspace = useScriptWorkspace();
  const { state } = controller;
  const [page, setPage] = useState<PageId>('new-video');
  const [setupFocus, setSetupFocus] = useState<string | null>(null);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [releaseNotesOpen, setReleaseNotesOpen] = useState(false);
  const [devKit, setDevKit] = useState(() => window.location.hash === '#/dev/ui-kit');
  const [devEval, setDevEval] = useState(() => window.location.hash === '#/dev/eval');
  useEffect(() => {
    const onHash = () => {
      setDevKit(window.location.hash === '#/dev/ui-kit');
      setDevEval(window.location.hash === '#/dev/eval');
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const appVer = state?.capabilities.versions.app;
    const seen = state?.settings.lastSeenVersion;
    if (appVer && seen && seen !== appVer) {
      setReleaseNotesOpen(true);
    }
  }, [state?.capabilities.versions.app, state?.settings.lastSeenVersion]);

  const theme = state?.settings.theme ?? 'dark';
  const language = state?.settings.language ?? 'en';

  const requestedPage = useRef<PageId | null>(null);
  const userNavigated = useRef(false);
  useEffect(() => {
    if (userNavigated.current || !state || !isPageId(state.settings.lastPage)) return;
    const last = state.settings.lastPage;
    if (requestedPage.current !== null && requestedPage.current !== last) return;
    if (requestedPage.current === last) requestedPage.current = null;
    setPage(last);
  }, [state?.settings.lastPage]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.style.colorScheme = theme;
    const app = state?.settings.appearance;
    if (app) {
      root.style.setProperty('--app-custom-bg', app.backgroundColor);
      root.style.setProperty('--app-custom-text', app.textColor);
      root.style.setProperty('--app-custom-accent', app.accentColor);
      root.dataset.toggleStyle = app.toggleStyle;
    }
  }, [theme, state?.settings.appearance]);

  useEffect(() => {
    setLocale(language);
  }, [language]);

  const navigate = (next: PageId) => {
    requestedPage.current = next;
    userNavigated.current = true;
    setPage(next);
    void api.settings.update({ lastPage: next });
  };

  const openSetup = (focus: string) => {
    setSetupFocus(focus);
    navigate('setup');
  };

  if (devKit) return <DevUIKitPage />;
  if (devEval) return <DevEvalPage />;

  const content = () => {
    switch (page) {
      case 'new-video':
        return <NewVideoPage workspace={workspace} controller={controller} onNavigate={navigate} />;
      case 'projects':
        return <ProjectsPage workspace={workspace} onOpen={() => navigate('new-video')} />;
      case 'seasons':
        return <SeasonsPage workspace={workspace} />;
      case 'cast':
        return <CharactersPage workspace={workspace} />;
      case 'voice':
        return <VoiceStudioPage workspace={workspace} controller={controller} />;
      case 'consistency':
        return <ConsistencyLibraryPage projectId={workspace.projectId} />;
      case 'camera':
        return <CameraLibraryPage />;
      case 'novels':
        return (
          <NovelLibraryPage
            onOpenInScriptPipeline={(chapter) => {
              workspace.patchForm({ title: chapter.title, script: chapter.text });
              workspace.setView('create');
              navigate('new-video');
            }}
          />
        );
      case 'screening':
        return <ScreeningRoomPage workspace={workspace} />;
      case 'models':
        return <ModelsPage />;
      case 'accounts':
        return <AccountsPage />;
      case 'ledger':
        return <LedgerPage controller={controller} />;
      case 'pro':
        return <ProPage />;
      case 'setup':
        return (
          <SetupPage
            state={state}
            focus={setupFocus}
            onFocusConsumed={() => setSetupFocus(null)}
          />
        );
      case 'settings':
        return <SettingsPage controller={controller} />;
      case 'how-to-use':
        return <HowToUsePage />;
      case 'batch':
        return <BatchPage />;
      default:
        return null;
    }
  };
  const related = RELATED_PAGES.find((group) => group.includes(page));

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background text-text">
      <a
        href="#main"
        data-testid="skip-link"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:text-body focus:shadow-raised"
      >
        {t('a11y.skipToContent')}
      </a>
      <Sidebar
        current={page}
        onNavigate={navigate}
        engineReady={worker.ready}
        engineRunning={worker.running}
        restarts={worker.restarts}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-surface px-4 xl:px-6">
          <div className="flex min-w-0 items-center gap-2 text-body">
            <span className="shrink-0 text-text-muted">{t(PAGE_LABEL[page])}</span>
            {page === 'new-video' && (workspace.project.title || workspace.form.title) && (
              <span className="min-w-0 truncate border-l border-border pl-2 font-semibold">{workspace.project.title || workspace.form.title}</span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {page === 'new-video' && <button type="button" aria-label="Open project cost ledger" onClick={() => navigate('ledger')} className="hidden rounded-md border border-border px-2.5 py-1 text-caption hover:bg-surface-raised lg:inline-flex">{t('nav.ledger')}</button>}
            <SetupPills engines={engines} setup={setup} onOpen={openSetup} />
            <button
              type="button"
              data-testid="feedback-open-btn"
              onClick={() => setFeedbackOpen(true)}
              className="rounded-md border border-border px-2.5 py-1 text-xs font-medium text-text hover:bg-surface-raised"
            >
              Feedback
            </button>
            <button
              type="button"
              data-testid="open-release-notes"
              onClick={() => setReleaseNotesOpen(true)}
              className="text-caption text-text-muted hover:text-text"
              title="View release notes"
            >
              v{state?.capabilities.versions.app ?? '0.0.0'}
            </button>
          </div>
        </header>

        <main id="main" tabIndex={-1} className="scrollbar-thin flex-1 overflow-y-auto">
          <div className={`mx-auto w-full px-4 py-5 xl:px-6 ${page === 'new-video' || page === 'projects' || page === 'screening' ? 'max-w-[1680px]' : 'max-w-6xl'}`}>
            {controller.error && (
              <p
                role="alert"
                className="mb-6 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger dark:bg-danger/10 dark:text-danger"
              >
                {controller.error}
              </p>
            )}
            {state && related && (
              <nav className="studio-context" aria-label="Related workspaces">
                {related.map((id) => <button key={id} type="button" aria-label={`Open ${t(PAGE_LABEL[id])} workspace`} aria-current={id === page ? 'page' : undefined}
                  onClick={() => navigate(id)}>{t(PAGE_LABEL[id])}</button>)}
              </nav>
            )}
            {state ? content() : <p className="text-sm text-text-muted">{t('common.loading')}</p>}
          </div>
        </main>
      </div>
      <FirstRunDialog />
      <FeedbackDialog open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
      <ReleaseNotesDialog
        open={releaseNotesOpen}
        onClose={() => {
          setReleaseNotesOpen(false);
          const appVer = state?.capabilities.versions.app;
          if (appVer) void controller.update({ lastSeenVersion: appVer });
        }}
      />
    </div>
  );
}

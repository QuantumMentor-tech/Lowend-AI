import { useEffect, useRef, useState } from 'react';
import Sidebar from './components/Sidebar';
import SetupPills from './components/SetupPills';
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
import DevUIKitPage from './pages/DevUIKitPage';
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
  const [devKit, setDevKit] = useState(() => window.location.hash === '#/dev/ui-kit');
  useEffect(() => {
    const onHash = () => setDevKit(window.location.hash === '#/dev/ui-kit');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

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
  }, [theme]);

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
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-border bg-surface/70 px-6 backdrop-blur">
          <span className="text-body font-medium text-text-muted">{t(PAGE_LABEL[page])}</span>
          <div className="flex items-center gap-3">
            <SetupPills engines={engines} setup={setup} onOpen={openSetup} />
            <span className="text-caption text-text-muted">
              v{state?.capabilities.versions.app ?? '0.0.0'}
            </span>
          </div>
        </header>

        <main id="main" tabIndex={-1} className="flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-5xl px-6 py-8 sm:px-8">
            {controller.error && (
              <p
                role="alert"
                className="mb-6 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger dark:bg-danger/10 dark:text-danger"
              >
                {controller.error}
              </p>
            )}
            {state ? content() : <p className="text-sm text-text-muted">{t('common.loading')}</p>}
          </div>
        </main>
      </div>
      <FirstRunDialog />
    </div>
  );
}

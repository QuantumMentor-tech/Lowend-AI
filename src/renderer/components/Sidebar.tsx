import type { PageId } from '../lib/pages';
import { t } from '../i18n';
import { Icon } from './Icon';

const NAV: { id: PageId; labelKey: string }[] = [
  { id: 'new-video', labelKey: 'nav.newVideo' },
  { id: 'projects', labelKey: 'nav.projects' },
  { id: 'seasons', labelKey: 'nav.seasons' },
  { id: 'cast', labelKey: 'nav.characters' },
  { id: 'consistency', labelKey: 'nav.consistency' },
  { id: 'camera', labelKey: 'nav.camera' },
  { id: 'novels', labelKey: 'nav.novels' },
  { id: 'screening', labelKey: 'nav.screening' },
  { id: 'voice', labelKey: 'nav.voiceStudio' },
  { id: 'models', labelKey: 'nav.models' },
  { id: 'accounts', labelKey: 'nav.accounts' },
  { id: 'ledger', labelKey: 'nav.ledger' },
  { id: 'pro', labelKey: 'nav.pro' },
  { id: 'batch', labelKey: 'nav.batch' },
  { id: 'setup', labelKey: 'nav.setup' },
  { id: 'settings', labelKey: 'nav.settings' },
  { id: 'how-to-use', labelKey: 'nav.howToUse' },
];

export interface SidebarProps {
  current: PageId;
  onNavigate(page: PageId): void;
  engineReady: boolean;
  engineRunning: boolean;
  restarts: number;
}

export default function Sidebar({ current, onNavigate, engineReady, engineRunning, restarts }: SidebarProps) {
  const state = engineReady ? 'online' : engineRunning ? 'starting' : 'offline';
  const dot =
    state === 'online' ? 'bg-success/100' : state === 'starting' ? 'bg-warning animate-pulse' : 'bg-danger/100';

  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-border bg-white dark:border-border dark:bg-surface">
      <div className="flex items-center gap-2.5 px-5 pb-4 pt-5">
        <div className="grid h-9 w-9 place-items-center rounded-lg bg-primary text-primary-contrast shadow-sm">
          <Icon name="play" className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">{t('app.name')}</div>
          <div className="truncate text-[11px] text-text-muted">{t('app.tagline')}</div>
        </div>
      </div>

      <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-2" aria-label="Main">
        {NAV.map((item) => {
          const active = item.id === current;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`nav-${item.id}`}
              aria-current={active ? 'page' : undefined}
              onClick={() => onNavigate(item.id)}
              className={[
                'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors',
                active
                  ? 'bg-primary/10 font-medium text-primary dark:bg-primary/15 dark:text-primary'
                  : 'text-text-muted hover:bg-surface-raised dark:text-text-muted dark:hover:bg-surface-raised/70',
              ].join(' ')}
            >
              <Icon name={item.id} className="h-[18px] w-[18px] shrink-0" />
              <span className="truncate">{t(item.labelKey)}</span>
            </button>
          );
        })}
      </nav>

      <div className="shrink-0 border-t border-border px-4 py-3 dark:border-border">
        <div className="flex items-center gap-2 text-xs text-text-muted">
          <span className={`h-2 w-2 rounded-full ${dot}`} />
          <span className="truncate">
            {state === 'online'
              ? t('engine.online')
              : state === 'starting'
                ? t('engine.starting')
                : t('engine.offline')}
          </span>
        </div>
        <div className="mt-1 text-[11px] text-text-muted">
          {t('engine.restarts', { count: restarts })}
        </div>
      </div>
    </aside>
  );
}

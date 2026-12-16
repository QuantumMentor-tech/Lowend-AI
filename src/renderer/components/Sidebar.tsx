import type { PageId } from '../lib/pages';
import { t } from '../i18n';
import { Icon } from './Icon';

const NAV: { label: string; items: { id: PageId; labelKey: string }[] }[] = [
  { label: 'Workspace', items: [
  { id: 'new-video', labelKey: 'nav.newVideo' },
  { id: 'projects', labelKey: 'nav.projects' },
  { id: 'seasons', labelKey: 'nav.seasons' },
  { id: 'batch', labelKey: 'nav.batch' },
  { id: 'screening', labelKey: 'nav.screening' },
  ] },
  { label: 'Libraries', items: [
  { id: 'cast', labelKey: 'nav.characters' },
  { id: 'consistency', labelKey: 'nav.consistency' },
  { id: 'camera', labelKey: 'nav.camera' },
  { id: 'novels', labelKey: 'nav.novels' },
  { id: 'voice', labelKey: 'nav.voiceStudio' },
  ] },
  { label: 'Studio tools', items: [
  { id: 'models', labelKey: 'nav.models' },
  { id: 'accounts', labelKey: 'nav.accounts' },
  { id: 'ledger', labelKey: 'nav.ledger' },
  { id: 'pro', labelKey: 'nav.pro' },
  { id: 'setup', labelKey: 'nav.setup' },
  { id: 'settings', labelKey: 'nav.settings' },
  { id: 'how-to-use', labelKey: 'nav.howToUse' },
  ] },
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
    <aside className="flex w-42 shrink-0 flex-col border-r border-border bg-surface xl:w-48">
      <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-border px-3">
        <div className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-primary text-primary-contrast">
          <Icon name="play" className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">{t('app.name')}</div>
        </div>
      </div>

      <nav className="scrollbar-thin min-h-0 flex-1 space-y-4 overflow-y-auto px-2.5 py-3" aria-label="Main">
        {NAV.map((group) => (
          <div key={group.label} role="group" aria-label={group.label}>
            <div className="px-2 pb-1 text-caption font-semibold text-text-muted">{group.label}</div>
            {group.items.map((item) => {
          const active = item.id === current;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`nav-${item.id}`}
              aria-current={active ? 'page' : undefined}
              onClick={() => onNavigate(item.id)}
              className={[
                'flex min-h-8 w-full items-center gap-2 rounded-md px-2 text-left text-caption transition-colors',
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
          </div>
        ))}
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
        <div className="sr-only">{t('engine.restarts', { count: restarts })}</div>
      </div>
    </aside>
  );
}

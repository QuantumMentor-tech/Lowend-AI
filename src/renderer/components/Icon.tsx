import type { PageId } from '../lib/pages';

export type IconName =
  | PageId
  | 'engine'
  | 'check'
  | 'dot'
  | 'clock'
  | 'folder'
  | 'key'
  | 'sun'
  | 'moon'
  | 'play'
  | 'pause'
  | 'stop'
  | 'refresh'
  | 'more'
  | 'close'
  | 'search'
  | 'warning'
  | 'info'
  | 'chevron-down'
  | 'chevron-right'
  | 'download'
  | 'shots'
  | 'person'
  | 'place'
  | 'lock';

const PATHS: Record<IconName, string> = {
  'new-video': 'M12 5v14M5 12h14',
  projects: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  seasons: 'M4 6h16M4 12h16M4 18h10',
  cast: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM4 21v-1a6 6 0 0 1 12 0v1M20 21v-1a4 4 0 0 0-3-3.9',
  consistency: 'M12 2l3 6 6 .9-4.3 4.2 1 6-5.7-3-5.7 3 1-6L3 8.9 9 8z',
  camera: 'M4 7h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2zm14 3 4-2v8l-4-2z',
  novels: 'M4 5a2 2 0 0 1 2-2h12v18H6a2 2 0 0 1-2-2V5zm4 3h6M8 12h6',
  screening: 'M3 5h18v12H3zM8 21h8M12 17v4M10 9l5 3-5 3z',
  voice: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  setup:
    'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 8a1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  settings:
    'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1',
  'how-to-use': 'M12 17v.01M9.1 9a3 3 0 1 1 4.8 2.4c-.9.7-1.9 1.3-1.9 2.6M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z',
  batch: 'M4 6h4v4H4zM10 7h10M4 14h4v4H4zM10 15h10M4 21h4M10 21h10',
  models: 'M4 7h16v10H4zM8 7v10M16 7v10M2 10h2M2 14h2M20 10h2M20 14h2',
  accounts: 'M12 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM4 21v-1a8 8 0 0 1 16 0v1M17 8h4v4',
  ledger: 'M5 3h14v18H5zM8 7h8M8 11h8M8 15h5',
  pro: 'M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.9z',
  engine: 'M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01',
  check: 'M20 6 9 17l-5-5',
  dot: 'M12 12h.01',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  key: 'M21 2l-2 2m-7.6 7.6a5.5 5.5 0 1 1-7.8 7.8 5.5 5.5 0 0 1 7.8-7.8zm0 0L15.5 7.5m0 0 3 3L22 7l-3-3',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  play: 'M6 4l14 8-14 8z',
  pause: 'M8 5v14M16 5v14',
  stop: 'M6 6h12v12H6z',
  refresh: 'M21 12a9 9 0 1 1-3-6.7M21 3v6h-6',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  close: 'M6 6l12 12M18 6L6 18',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
  warning: 'M12 3l10 18H2zM12 9v5M12 17h.01',
  info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 11v6M12 7h.01',
  'chevron-down': 'M6 9l6 6 6-6',
  'chevron-right': 'M9 6l6 6-6 6',
  download: 'M12 3v12M7 10l5 5 5-5M5 21h14',
  shots: 'M4 6h16v12H4zM8 6l2-2h4l2 2M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  place: 'M12 22s7-6.4 7-12A7 7 0 0 0 5 10c0 5.6 7 12 7 12zM12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  lock: 'M6 11h12v10H6zM9 11V8a3 3 0 0 1 6 0v3',
};

export function Icon({ name, className = 'h-5 w-5' }: { name: IconName; className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

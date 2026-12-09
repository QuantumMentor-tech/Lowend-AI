import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { t } from '../i18n';
import { Icon, type IconName } from '../components/Icon';

/* -------------------------------------------------------------------------- */
/* Tokens are CSS variables in styles.css and Tailwind theme names:            */
/* bg-background, bg-surface, text-text-muted, border-border, text-title, etc.  */
/* -------------------------------------------------------------------------- */

type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'tier';

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';
const TARGET = 'min-h-9 min-w-9';

const TONE: Record<Tone, string> = {
  neutral: 'bg-surface-raised text-text-muted border-border',
  success: 'border-success/30 bg-success/10 text-success',
  warning: 'border-warning/30 bg-warning/10 text-warning',
  danger: 'border-danger/30 bg-danger/10 text-danger',
  info: 'border-info/30 bg-info/10 text-info',
  tier: 'border-primary/30 bg-primary/10 text-primary',
};

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

const BUTTON_SIZE: Record<ButtonSize, string> = {
  sm: 'min-h-9 px-2.5 text-caption',
  md: 'min-h-9 px-3 text-body',
  lg: 'min-h-11 px-4 text-body',
};
const BUTTON_VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-primary-contrast hover:opacity-90 shadow-sm',
  secondary: 'border border-border bg-surface text-text hover:bg-surface-raised',
  ghost: 'text-text-muted hover:bg-surface-raised hover:text-text',
  danger: 'border border-danger/30 bg-surface text-danger hover:bg-danger/10',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
  children?: ReactNode;
}

/** Primary action button. Use one primary per card/row. */
export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  children,
  className = '',
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex ${TARGET} cursor-pointer items-center justify-center gap-1.5 rounded-md font-medium transition-colors duration-fast disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS} ${BUTTON_SIZE[size]} ${BUTTON_VARIANT[variant]} ${className}`}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <Spinner /> : icon}
      {children}
    </button>
  );
}

/** Icon-only action; always pass an accessible label and a tooltip. */
export function IconButton({
  label,
  icon,
  variant = 'ghost',
  size = 'md',
  className = '',
  ...rest
}: Omit<ButtonProps, 'children' | 'icon'> & { label: string; icon: IconName }) {
  return (
    <Tooltip label={label}>
      <Button
        variant={variant}
        size={size}
        aria-label={label}
        title={label}
        className={`${TARGET} px-0 ${size === 'sm' ? 'w-9' : size === 'lg' ? 'w-11' : 'w-9'} ${className}`}
        {...rest}
      >
        <Icon name={icon} />
      </Button>
    </Tooltip>
  );
}

/** Status chip with an icon plus text, never colour alone. */
export function Badge({
  tone = 'neutral',
  icon = 'dot',
  children,
}: {
  tone?: Tone;
  icon?: IconName;
  children: ReactNode;
}) {
  return (
    <span className={`inline-flex min-h-6 items-center gap-1.5 rounded-pill border px-2 text-caption ${TONE[tone]}`}>
      <Icon name={icon} className="h-3.5 w-3.5" />
      {children}
    </span>
  );
}

export function Card({
  children,
  className = '',
  as: Tag = 'section',
  id,
  'data-testid': testId,
}: {
  children: ReactNode;
  className?: string;
  as?: 'section' | 'div' | 'article';
  id?: string;
  'data-testid'?: string;
}) {
  return (
    <Tag id={id} data-testid={testId} className={`rounded-xl border border-border bg-surface p-section shadow-raised ${className}`}>{children}</Tag>
  );
}

/** A single row; interactive rows are keyboard-reachable buttons. */
export function ListRow({
  title,
  subtitle,
  leading,
  trailing,
  selected = false,
  disabled = false,
  onClick,
  testId,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
  selected?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  testId?: string;
}) {
  const content = (
    <>
      {leading}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body">{title}</span>
        {subtitle && <span className="block truncate text-caption text-text-muted">{subtitle}</span>}
      </span>
      {trailing}
    </>
  );
  const base = `flex w-full ${TARGET} items-center gap-3 rounded-md px-3 py-2 text-left ${
    selected ? 'bg-primary/10 text-primary' : 'text-text hover:bg-surface-raised'
  }`;
  return onClick ? (
    <button type="button" className={`${base} ${FOCUS} disabled:opacity-40`} disabled={disabled} onClick={onClick} data-testid={testId}>
      {content}
    </button>
  ) : (
    <div className={base} data-testid={testId}>
      {content}
    </div>
  );
}

/** Determinate progress; pass value=null for an indeterminate bar. */
export function ProgressBar({
  value,
  label,
  testId,
}: {
  value: number | null;
  label?: string;
  testId?: string;
}) {
  const clamped = value === null ? null : Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className="w-full">
      {label && (
        <div className="mb-1 flex justify-between text-caption text-text-muted">
          <span>{label}</span>
          {clamped !== null && <span>{clamped}%</span>}
        </div>
      )}
      <div
        className="relative h-2 w-full overflow-hidden rounded-pill bg-surface-raised"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clamped ?? undefined}
        aria-label={label}
        data-testid={testId}
        data-progress={clamped ?? undefined}
      >
        <div
          className={`h-full rounded-pill bg-primary ${clamped === null ? 'w-1/3 animate-indeterminate' : 'transition-[width] duration-base'}`}
          style={{ width: clamped === null ? undefined : `${clamped}%` }}
        />
      </div>
    </div>
  );
}

export function Stepper({
  steps,
  current,
  label = t('uiKit.progress'),
}: {
  steps: string[];
  current: number;
  label?: string;
}) {
  return (
    <ol className="flex flex-wrap items-center gap-2" aria-label={label}>
      {steps.map((step, index) => {
        const state = index < current ? 'done' : index === current ? 'current' : 'todo';
        return (
          <li key={step} className="flex items-center gap-2" aria-current={state === 'current' ? 'step' : undefined}>
            <span
              className={`grid h-7 w-7 place-items-center rounded-pill border text-caption ${
                state === 'done'
                  ? 'border-success/40 bg-success/10 text-success'
                  : state === 'current'
                    ? 'border-primary bg-primary text-primary-contrast'
                    : 'border-border text-text-muted'
              }`}
            >
              {state === 'done' ? <Icon name="check" className="h-4 w-4" /> : index + 1}
            </span>
            <span className={`text-caption ${state === 'todo' ? 'text-text-muted' : 'text-text'}`}>{step}</span>
            {index < steps.length - 1 && <span className="h-px w-5 bg-border" aria-hidden="true" />}
          </li>
        );
      })}
    </ol>
  );
}

export function Tabs({
  tabs,
  value,
  onChange,
  label = t('uiKit.tabs'),
}: {
  tabs: { id: string; label: string; icon?: IconName }[];
  value: string;
  onChange(value: string): void;
  label?: string;
}) {
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const index = tabs.findIndex((tab) => tab.id === value);
    const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length : (index - 1 + tabs.length) % tabs.length;
    onChange(tabs[next].id);
  };
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 border-b border-border" onKeyDown={onKey}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={value === tab.id}
          tabIndex={value === tab.id ? 0 : -1}
          onClick={() => onChange(tab.id)}
          className={`${TARGET} inline-flex items-center gap-1.5 border-b-2 px-3 text-body ${FOCUS} ${
            value === tab.id ? 'border-primary text-primary' : 'border-transparent text-text-muted hover:text-text'
          }`}
        >
          {tab.icon && <Icon name={tab.icon} className="h-4 w-4" />}
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export function SegmentedControl({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: string; label: string }[];
  value: string;
  onChange(value: string): void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-md border border-border bg-surface p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          className={`${TARGET} rounded-sm px-2.5 text-caption ${FOCUS} ${
            value === option.value ? 'bg-primary text-primary-contrast' : 'text-text-muted hover:text-text'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Tooltip({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  return (
    <span className="group relative inline-flex">
      <span aria-describedby={id}>{children}</span>
      <span
        id={id}
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-surface-raised px-2 py-1 text-caption text-text shadow-overlay group-hover:block group-focus-within:block"
      >
        {label}
      </span>
    </span>
  );
}

export function Popover({
  trigger,
  children,
  label,
}: {
  trigger: ReactNode;
  children: ReactNode;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: Event) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative inline-flex">
      <button type="button" aria-label={label} aria-expanded={open} onClick={() => setOpen((v) => !v)} className={FOCUS}>
        {trigger}
      </button>
      {open && (
        <div role="dialog" aria-label={label} className="absolute right-0 top-full z-40 mt-1 min-w-44 rounded-md border border-border bg-surface-raised p-1 shadow-overlay">
          {children}
        </div>
      )}
    </div>
  );
}

export interface MenuItem {
  id: string;
  label: string;
  icon?: IconName;
  danger?: boolean;
  disabled?: boolean;
  onSelect(): void;
}

/** Overflow menu. Put secondary row/card actions here. */
export function Menu({ items, label = t('uiKit.more') }: { items: MenuItem[]; label?: string }) {
  return (
    <Popover label={label} trigger={<Icon name="more" className="h-4 w-4" />}>
      <div role="menu" aria-label={label}>
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onClick={item.onSelect}
            className={`flex w-full ${TARGET} items-center gap-2 rounded-sm px-2 text-left text-caption ${FOCUS} disabled:opacity-40 ${
              item.danger ? 'text-danger hover:bg-danger/10' : 'text-text hover:bg-surface'
            }`}
          >
            {item.icon && <Icon name={item.icon} className="h-4 w-4" />}
            {item.label}
          </button>
        ))}
      </div>
    </Popover>
  );
}

export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
}: {
  open: boolean;
  onClose(): void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-background/70 p-gutter backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-lg rounded-xl border border-border bg-surface shadow-overlay">
        <div className="flex items-center justify-between border-b border-border p-section">
          <h2 className="text-section">{title}</h2>
          <IconButton label={t('uiKit.close')} icon="close" onClick={onClose} />
        </div>
        <div className="p-section text-body text-text-muted">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-border p-section">{footer}</div>}
      </div>
    </div>
  );
}

export function Drawer({
  open,
  onClose,
  title,
  children,
  side = 'right',
}: {
  open: boolean;
  onClose(): void;
  title: string;
  children: ReactNode;
  side?: 'left' | 'right';
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-background/70 backdrop-blur-sm">
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`absolute bottom-0 top-0 w-full max-w-md border-border bg-surface p-section shadow-overlay ${side === 'right' ? 'right-0 border-l' : 'left-0 border-r'}`}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-section">{title}</h2>
          <IconButton label={t('uiKit.close')} icon="close" onClick={onClose} />
        </div>
        <div className="mt-section text-body text-text-muted">{children}</div>
      </aside>
    </div>
  );
}

export function Toast({
  tone = 'info',
  message,
  onClose,
}: {
  tone?: Exclude<Tone, 'tier'>;
  message: string;
  onClose(): void;
}) {
  return (
    <div role="status" className={`flex ${TARGET} items-center gap-2 rounded-md border px-3 py-2 text-body shadow-raised animate-toast-in ${TONE[tone]}`}>
      <Icon name={tone === 'danger' || tone === 'warning' ? 'warning' : 'check'} className="h-4 w-4" />
      <span className="flex-1">{message}</span>
      <IconButton label={t('uiKit.dismiss')} icon="close" size="sm" onClick={onClose} />
    </div>
  );
}

export function EmptyState({
  title,
  body,
  icon = 'dot',
  action,
}: {
  title: string;
  body: string;
  icon?: IconName;
  action?: ReactNode;
}) {
  return (
    <Card className="flex flex-col items-center gap-3 py-10 text-center">
      <span className="grid h-11 w-11 place-items-center rounded-pill bg-surface-raised text-text-muted">
        <Icon name={icon} />
      </span>
      <h2 className="text-section">{title}</h2>
      <p className="max-w-md text-body text-text-muted">{body}</p>
      {action}
    </Card>
  );
}

export function Skeleton({ lines = 3, label = t('uiKit.loading') }: { lines?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-2">
      {Array.from({ length: lines }, (_, index) => (
        <div key={index} className="h-3 animate-pulse rounded-pill bg-surface-raised" style={{ width: `${100 - index * 12}%` }} />
      ))}
    </div>
  );
}

export function SearchInput({
  value,
  onChange,
  label = t('uiKit.search'),
  placeholder,
}: {
  value: string;
  onChange(value: string): void;
  label?: string;
  placeholder?: string;
}) {
  return (
    <label className="relative block">
      <span className="sr-only">{label}</span>
      <Icon name="search" className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-text-muted" />
      <input
        type="search"
        aria-label={label}
        value={value}
        placeholder={placeholder ?? label}
        onChange={(event) => onChange(event.target.value)}
        className={`${TARGET} w-full rounded-md border border-border bg-surface pl-8 pr-8 text-body text-text placeholder:text-text-muted ${FOCUS}`}
      />
      {value && (
        <button
          type="button"
          aria-label={t('uiKit.clearSearch')}
          onClick={() => onChange('')}
          className={`absolute right-1 top-1 grid h-7 w-7 place-items-center rounded-sm text-text-muted ${FOCUS}`}
        >
          <Icon name="close" className="h-3.5 w-3.5" />
        </button>
      )}
    </label>
  );
}

export function Banner({
  tone = 'info',
  title,
  children,
  action,
}: {
  tone?: Exclude<Tone, 'tier'>;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div role="status" className={`flex flex-wrap items-center gap-3 rounded-md border p-3 text-body ${TONE[tone]}`}>
      <Icon name={tone === 'danger' || tone === 'warning' ? 'warning' : 'info'} className="h-4 w-4" />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{title}</p>
        {children && <div className="text-caption opacity-90">{children}</div>}
      </div>
      {action}
    </div>
  );
}

export function KeyValueList({ rows }: { rows: { label: string; value: ReactNode; mono?: boolean }[] }) {
  return (
    <dl className="divide-y divide-border">
      {rows.map((row) => (
        <div key={row.label} className="grid grid-cols-[minmax(6rem,1fr)_2fr] gap-3 py-1.5">
          <dt className="text-caption uppercase tracking-wide text-text-muted">{row.label}</dt>
          <dd className={`break-all text-body text-text ${row.mono ? 'font-mono text-caption' : ''}`}>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="h-3.5 w-3.5 animate-spin rounded-pill border-2 border-current border-t-transparent"
    />
  );
}




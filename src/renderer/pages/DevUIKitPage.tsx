import { useEffect, useState, type ReactNode } from 'react';
import { t } from '../i18n';
import { Icon } from '../components/Icon';
import {
  Badge,
  Banner,
  Button,
  Card,
  Dialog,
  Drawer,
  EmptyState,
  IconButton,
  KeyValueList,
  ListRow,
  Menu,
  ProgressBar,
  SearchInput,
  SegmentedControl,
  Skeleton,
  Stepper,
  Tabs,
  Toast,
  Tooltip,
} from '../design-system';
import { DS_TOKENS } from '../design-system/tokens';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <h2 className="mb-3 text-section">{title}</h2>
      <div className="space-y-4">{children}</div>
    </Card>
  );
}

const COLOR_CLASS: Record<string, string> = {
  background: 'bg-background',
  surface: 'bg-surface',
  'surface-raised': 'bg-surface-raised',
  border: 'bg-border',
  text: 'bg-text',
  'text-muted': 'bg-text-muted',
  primary: 'bg-primary',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info',
};

const RADIUS_CLASS: Record<string, string> = {
  sm: 'rounded-sm',
  md: 'rounded-md',
  lg: 'rounded-lg',
  xl: 'rounded-xl',
  pill: 'rounded-pill',
};

export default function DevUIKitPage() {
  const [dark, setDark] = useState(true);
  const [tab, setTab] = useState('one');
  const [segment, setSegment] = useState('two');
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [toast, setToast] = useState(true);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    return () => {
      document.documentElement.classList.add('dark');
      document.documentElement.style.colorScheme = 'dark';
    };
  }, [dark]);

  return (
    <div className="min-h-screen bg-background p-section text-text" data-testid="ui-kit">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-title">{t('uiKit.demo.title')}</h1>
          <p className="text-body text-text-muted">/dev/ui-kit Â· hidden developer gallery</p>
        </div>
        <Button
          data-testid="ui-kit-theme"
          variant="secondary"
          icon={<Icon name={dark ? 'moon' : 'sun'} />}
          onClick={() => setDark((value) => !value)}
        >
          {dark ? t('uiKit.demo.light') : t('uiKit.demo.dark')}
        </Button>
      </header>

      <div className="grid gap-section xl:grid-cols-2">
        <Section title={t('uiKit.demo.tokens')}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {DS_TOKENS.colors.map((color) => (
              <div key={color} className="rounded-md border border-border p-2 text-caption">
                <div className={`mb-1 h-8 rounded-sm ${COLOR_CLASS[color]}`} />
                {color}
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {DS_TOKENS.spacing.map((space) => (
              <span key={space} className="rounded-sm bg-surface-raised px-2 py-1 text-caption">{space}</span>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {DS_TOKENS.radius.map((radius) => (
              <span key={radius} className={`border border-border bg-surface-raised px-3 py-2 ${RADIUS_CLASS[radius]}`}>{radius}</span>
            ))}
          </div>
          <div className="space-y-1">
            <p className="text-title">Title</p>
            <p className="text-section">Section</p>
            <p className="text-body">Body</p>
            <p className="text-caption text-text-muted">Caption</p>
          </div>
          <div className="flex gap-2">
            <div className="h-10 flex-1 rounded-md bg-surface shadow-raised" />
            <div className="h-10 flex-1 rounded-md bg-surface-raised shadow-overlay" />
          </div>
          <div className="flex gap-2">
            <span className="rounded-pill bg-primary px-3 py-1 text-caption text-primary-contrast">fast</span>
            <span className="rounded-pill bg-primary px-3 py-1 text-caption text-primary-contrast">base</span>
            <span className="rounded-pill bg-primary px-3 py-1 text-caption text-primary-contrast">slow</span>
          </div>
        </Section>

        <Section title={t('uiKit.demo.buttons')}>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary">{t('uiKit.demo.primary')}</Button>
            <Button variant="secondary">{t('uiKit.demo.secondary')}</Button>
            <Button variant="ghost">{t('uiKit.demo.ghost')}</Button>
            <Button variant="danger" icon={<Icon name="warning" />}>{t('uiKit.demo.danger')}</Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm">Small</Button>
            <Button size="md">Medium</Button>
            <Button size="lg">Large</Button>
            <Button loading>{t('uiKit.demo.loading')}</Button>
            <Button disabled>Disabled</Button>
          </div>
          <div className="flex gap-2">
            <IconButton label="Refresh" icon="refresh" />
            <IconButton label="More" icon="more" variant="secondary" />
            <Tooltip label="Tooltip content"><Button variant="ghost">Hover / focus me</Button></Tooltip>
          </div>
        </Section>

        <Section title={t('uiKit.demo.status')}>
          <div className="flex flex-wrap gap-2">
            <Badge>Neutral</Badge>
            <Badge tone="success" icon="check">Success</Badge>
            <Badge tone="warning" icon="warning">Warning</Badge>
            <Badge tone="danger" icon="warning">Danger</Badge>
            <Badge tone="info" icon="info">Info</Badge>
            <Badge tone="tier" icon="pro">Pro</Badge>
          </div>
          <div className="flex gap-2">
            <Toast message="Saved successfully." onClose={() => setToast(false)} />
            {!toast && <Button onClick={() => setToast(true)}>Show toast</Button>}
          </div>
        </Section>

        <Section title={t('uiKit.demo.surfaces')}>
          <Card className="p-3">
            <div className="flex items-center justify-between">
              <h3 className="text-section">{t('uiKit.demo.card')}</h3>
              <Menu
                items={[
                  { id: 'edit', label: 'Edit', icon: 'settings', onSelect: () => undefined },
                  { id: 'delete', label: t('uiKit.demo.danger'), icon: 'close', danger: true, onSelect: () => undefined },
                ]}
              />
            </div>
            <Button variant="primary" className="mt-3">{t('uiKit.demo.primary')}</Button>
          </Card>
          <div className="rounded-md border border-border">
            <ListRow title={t('uiKit.demo.row')} subtitle={t('uiKit.demo.rowHint')} leading={<Icon name="folder" />} trailing={<Badge tone="success">Ready</Badge>} />
            <ListRow title="Selected row" selected onClick={() => undefined} trailing={<Icon name="chevron-right" />} />
            <ListRow title="Disabled row" disabled />
          </div>
          <KeyValueList rows={[{ label: 'Engine', value: 'ComfyUI', mono: true }, { label: 'State', value: <Badge tone="success">Running</Badge> }]} />
        </Section>

        <Section title={t('uiKit.demo.progress')}>
          <ProgressBar value={64} label="Determinate" />
          <ProgressBar value={null} label="Indeterminate" />
          <Stepper steps={['Script', 'Storyboard', 'Voice', 'Render']} current={2} />
        </Section>

        <Section title={t('uiKit.demo.controls')}>
          <Tabs tabs={[{ id: 'one', label: 'One', icon: 'dot' }, { id: 'two', label: 'Two', icon: 'folder' }]} value={tab} onChange={setTab} />
          <SegmentedControl
            label="Example segmented control"
            options={[{ value: 'one', label: '16:9' }, { value: 'two', label: '9:16' }, { value: 'three', label: '1:1' }]}
            value={segment}
            onChange={setSegment}
          />
          <SearchInput value={query} onChange={setQuery} placeholder="Search components" />
        </Section>

        <Section title={t('uiKit.demo.overlays')}>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setDialog(true)}>{t('uiKit.demo.openDialog')}</Button>
            <Button onClick={() => setDrawer(true)}>{t('uiKit.demo.openDrawer')}</Button>
          </div>
          <Dialog open={dialog} onClose={() => setDialog(false)} title="Confirm action" footer={<><Button variant="ghost" onClick={() => setDialog(false)}>Cancel</Button><Button variant="primary">Confirm</Button></>}>
            This dialog is keyboard reachable and closes with Escape.
          </Dialog>
          <Drawer open={drawer} onClose={() => setDrawer(false)} title="Details panel">
            Drawer content with the same tokens and focus ring.
          </Drawer>
        </Section>

        <Section title={t('uiKit.demo.feedback')}>
          <Banner tone="info" title="Information" action={<Button variant="ghost">Action</Button>}>Banner body text.</Banner>
          <Banner tone="warning" title="Warning" />
          <Banner tone="danger" title="Error" />
          <EmptyState title={t('uiKit.demo.empty')} body={t('uiKit.demo.emptyBody')} action={<Button variant="primary">{t('uiKit.demo.primary')}</Button>} />
          <Skeleton lines={3} />
        </Section>
      </div>
    </div>
  );
}



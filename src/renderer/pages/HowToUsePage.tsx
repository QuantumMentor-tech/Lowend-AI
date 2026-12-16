import { useMemo, useState } from 'react';
import { t } from '../i18n';
import { Card, CardTitle, PageHeader } from '../components/Page';
import Button from '../components/Button';
import InAppTip from '../components/InAppTip';
import { getApi } from '../lib/bridge';
import { SAMPLE_PROJECTS, type SampleProjectTemplate } from '../../core/onboarding/samples';
import { TROUBLESHOOTING_ROWS } from '../../core/onboarding/troubleshooting';
import { GUIDE_TOPICS, QUICK_START } from '../features/howto/topics';

const FIELD =
  'w-full rounded-lg border border-border bg-surface px-3 py-2 text-body text-text outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

export default function HowToUsePage() {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(GUIDE_TOPICS[0].id);
  const [sampleStatus, setSampleStatus] = useState<string | null>(null);
  const [pdfStatus, setPdfStatus] = useState<string | null>(null);
  const topics = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return GUIDE_TOPICS.filter((topic) => {
      if (!needle) return true;
      return (
        t(topic.titleKey).toLowerCase().includes(needle) ||
        t(topic.bodyKey).toLowerCase().includes(needle)
      );
    });
  }, [query]);
  const troubleshootingRows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return TROUBLESHOOTING_ROWS;
    return TROUBLESHOOTING_ROWS.filter(
      (r) =>
        r.code.toLowerCase().includes(needle) ||
        r.title.toLowerCase().includes(needle) ||
        r.symptom.toLowerCase().includes(needle) ||
        r.fix.toLowerCase().includes(needle),
    );
  }, [query]);
  const topic = GUIDE_TOPICS.find((entry) => entry.id === selected) ?? GUIDE_TOPICS[0];

  const loadSample = async (sample: SampleProjectTemplate) => {
    try {
      await getApi().studio.create({
        title: sample.title,
        type: sample.mode === 'studio' ? 'short' : 'standalone',
      });
      setSampleStatus(`Created sample project: "${sample.title}". Open Projects or New video to run it.`);
    } catch (err) {
      setSampleStatus(err instanceof Error ? err.message : 'Could not load sample project.');
    }
  };

  const exportQuickStartPdf = async () => {
    const res = await getApi().beta.exportQuickStartPdf();
    if (res.ok && res.path) {
      setPdfStatus(`Saved Quick-Start PDF (${res.bytes ?? 0} bytes) -> ${res.path}`);
    } else {
      setPdfStatus(res.error ?? 'Could not export Quick-Start PDF.');
    }
  };

  const jump = (id: string) => {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    document.getElementById(id)?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  };

  return (
    <div>
      <PageHeader title={t('page.howToUse.title')} lede={t('page.howToUse.lede')} />

      <div className="mb-3 flex flex-wrap items-center gap-2 text-caption">
        <Button variant="ghost" onClick={() => jump('howto-quick-start')}>{t('howTo.jump.quickStart')}</Button>
        <Button variant="ghost" onClick={() => jump('howto-comparison')}>{t('howTo.jump.compare')}</Button>
        <Button variant="ghost" onClick={() => jump('howto-samples')}>Sample projects</Button>
        <Button variant="ghost" onClick={() => jump('howto-troubleshooting')}>Troubleshooting</Button>
        <Button variant="ghost" onClick={() => jump('howto-topic')}>{t('howTo.jump.topic')}</Button>
        <span className="flex-1" />
        <Button variant="default" data-testid="export-quickstart-pdf" onClick={() => void exportQuickStartPdf()}>
          Export Quick-Start PDF
        </Button>
        <Button variant="ghost" onClick={() => window.print?.()}>
          Print
        </Button>
      </div>
      {pdfStatus && (
        <p data-testid="quickstart-pdf-status" className="mb-3 text-xs text-success">
          {pdfStatus}
        </p>
      )}
      <InAppTip
        id="help-centre"
        title="Search error codes directly"
        body="Type any error code (like auth, rate_limit, ENOSPC, or VULKAN_UNAVAILABLE) in the search box to jump to its fix."
      />

      <div className="studio-voice">
        <Card className="studio-pin">
          <div className="studio-section-header"><CardTitle>Help topics</CardTitle></div>
          <label className="text-[11px] uppercase tracking-wide text-text-muted">
            {t('howTo.search')}
            <input
              className={`${FIELD} mt-1`}
              data-testid="howto-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search: timeline, voice, costs…"
            />
          </label>
          <nav className="scrollbar-thin mt-3 max-h-[54vh] space-y-1 overflow-auto" aria-label="How-to topics">
            {topics.map((entry) => (
              <button
                key={entry.id}
                type="button"
                data-testid={`howto-topic-${entry.id}`}
                onClick={() => setSelected(entry.id)}
                className={`block w-full rounded-lg px-2 py-1.5 text-left text-xs ${
                  selected === entry.id
                    ? 'bg-primary/10 font-medium text-primary dark:bg-primary/10 dark:text-primary'
                    : 'text-text-muted hover:bg-surface-raised dark:text-text-muted dark:hover:bg-surface-raised'
                }`}
              >
                {t(entry.titleKey)}
              </button>
            ))}
            {topics.length === 0 && <p className="text-xs text-text-muted">{t('howTo.noResults')}</p>}
          </nav>
        </Card>

        <div className="space-y-4">
          <Card id="howto-quick-start">
            <CardTitle>{t('howTo.quickStart')}</CardTitle>
            <ol className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {QUICK_START.map((step) => (
                <li key={step.titleKey} className="rounded-lg border border-border p-3 dark:border-border">
                  <p className="text-sm font-semibold">{t(step.titleKey)}</p>
                  <p className="mt-1 text-xs leading-5 text-text-muted">{t(step.bodyKey)}</p>
                </li>
              ))}
            </ol>
          </Card>

          <Card id="howto-comparison">
            <CardTitle>{t('howTo.comparison')}</CardTitle>
            <div className="mt-3 overflow-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border">
                    <th className="py-2 pr-3 font-medium">{t('howTo.free')}</th>
                    <th className="py-2 font-medium">{t('howTo.pro')}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-border dark:border-border/60">
                    <td className="py-2 pr-3">{t('howTo.compareLocal')}</td>
                    <td className="py-2">{t('howTo.compareCloud')}</td>
                  </tr>
                  <tr className="border-b border-border dark:border-border/60">
                    <td className="py-2 pr-3">{t('howTo.compareKeys')}</td>
                    <td className="py-2">{t('howTo.compareKeysPro')}</td>
                  </tr>
                  <tr className="border-b border-border dark:border-border/60">
                    <td className="py-2 pr-3">{t('howTo.comparePrivacy')}</td>
                    <td className="py-2">{t('howTo.comparePrivacyPro')}</td>
                  </tr>
                  <tr>
                    <td className="py-2 pr-3">{t('howTo.compareCost')}</td>
                    <td className="py-2">{t('howTo.compareCostPro')}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>

          <Card id="howto-samples">
            <CardTitle>Sample Projects (by mode)</CardTitle>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {SAMPLE_PROJECTS.map((sample) => (
                <div
                  key={sample.id}
                  data-testid={`sample-card-${sample.mode}`}
                  className="flex flex-col justify-between rounded-lg border border-border p-3 text-xs"
                >
                  <div>
                    <div className="font-semibold text-text">{sample.title}</div>
                    <div className="mt-0.5 text-[11px] text-primary">
                      {sample.durationLabel} · {sample.estimatedCloudUsd}
                    </div>
                    <p className="mt-1 text-text-muted">{sample.description}</p>
                  </div>
                  <Button
                    variant="default"
                    className="mt-2"
                    data-testid={`load-sample-${sample.mode}`}
                    onClick={() => void loadSample(sample)}
                  >
                    Try sample
                  </Button>
                </div>
              ))}
            </div>
            {sampleStatus && (
              <p data-testid="sample-load-status" className="mt-2 text-xs text-success">
                {sampleStatus}
              </p>
            )}
          </Card>

          <Card id="howto-troubleshooting">
            <CardTitle>Troubleshooting Table (real error codes)</CardTitle>
            <div className="mt-3 max-h-72 overflow-auto">
              <table className="w-full text-left text-xs" data-testid="troubleshooting-table">
                <thead>
                  <tr className="border-b border-border text-text-muted">
                    <th className="py-1.5 pr-3">Code</th>
                    <th className="py-1.5 pr-3">Symptom</th>
                    <th className="py-1.5">Fix</th>
                  </tr>
                </thead>
                <tbody>
                  {troubleshootingRows.map((row) => (
                    <tr key={row.code} className="border-b border-border/50">
                      <td className="py-1.5 pr-3 font-mono font-medium text-text">{row.code}</td>
                      <td className="py-1.5 pr-3 text-text-muted">{row.symptom}</td>
                      <td className="py-1.5 text-text-muted">{row.fix}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card id="howto-topic">
            <CardTitle>{t(topic.titleKey)}</CardTitle>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-text-muted">
              {t(topic.bodyKey)}
            </p>
            <div className="mt-4 border-t border-border pt-3 dark:border-border">
              <p className="text-[11px] uppercase tracking-wide text-text-muted">{t('howTo.related')}</p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {topic.related.map((id) => {
                  const related = GUIDE_TOPICS.find((entry) => entry.id === id);
                  if (!related) return null;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setSelected(id)}
                      className="rounded-full border border-border px-2 py-0.5 text-[11px] text-primary hover:border-primary/35 dark:border-border dark:text-primary"
                    >
                      {t(related.titleKey)}
                    </button>
                  );
                })}
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

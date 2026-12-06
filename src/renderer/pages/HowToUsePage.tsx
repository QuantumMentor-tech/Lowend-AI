import { useMemo, useState } from 'react';
import { t } from '../i18n';
import { Card, CardTitle, PageHeader } from '../components/Page';
import Button from '../components/Button';
import { GUIDE_TOPICS, QUICK_START } from '../features/howto/topics';

const FIELD =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';

export default function HowToUsePage() {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(GUIDE_TOPICS[0].id);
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
  const topic = GUIDE_TOPICS.find((entry) => entry.id === selected) ?? GUIDE_TOPICS[0];

  const jump = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div>
      <PageHeader title={t('page.howToUse.title')} lede={t('page.howToUse.lede')} />

      <div className="mb-3 flex flex-wrap gap-2 text-xs">
        <Button variant="ghost" onClick={() => jump('howto-quick-start')}>Quick start</Button>
        <Button variant="ghost" onClick={() => jump('howto-comparison')}>Free vs Pro / Cloud</Button>
        <Button variant="ghost" onClick={() => jump('howto-topic')}>Topic</Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-[270px_1fr]">
        <Card className="h-fit">
          <label className="text-[11px] uppercase tracking-wide text-slate-400">
            {t('howTo.search')}
            <input
              className={`${FIELD} mt-1`}
              data-testid="howto-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search: timeline, voice, costs…"
            />
          </label>
          <nav className="mt-3 max-h-[60vh] space-y-1 overflow-auto" aria-label="How-to topics">
            {topics.map((entry) => (
              <button
                key={entry.id}
                type="button"
                data-testid={`howto-topic-${entry.id}`}
                onClick={() => setSelected(entry.id)}
                className={`block w-full rounded-lg px-2 py-1.5 text-left text-xs ${
                  selected === entry.id
                    ? 'bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-200'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {t(entry.titleKey)}
              </button>
            ))}
            {topics.length === 0 && <p className="text-xs text-slate-400">{t('howTo.noResults')}</p>}
          </nav>
        </Card>

        <div className="space-y-4">
          <Card id="howto-quick-start">
            <CardTitle>{t('howTo.quickStart')}</CardTitle>
            <ol className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {QUICK_START.map((step) => (
                <li key={step.titleKey} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                  <p className="text-sm font-semibold">{t(step.titleKey)}</p>
                  <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">{t(step.bodyKey)}</p>
                </li>
              ))}
            </ol>
          </Card>

          <Card id="howto-comparison">
            <CardTitle>{t('howTo.comparison')}</CardTitle>
            <div className="mt-3 overflow-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800">
                    <th className="py-2 pr-3 font-medium">{t('howTo.free')}</th>
                    <th className="py-2 font-medium">{t('howTo.pro')}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-slate-100 dark:border-slate-800/60">
                    <td className="py-2 pr-3">{t('howTo.compareLocal')}</td>
                    <td className="py-2">{t('howTo.compareCloud')}</td>
                  </tr>
                  <tr className="border-b border-slate-100 dark:border-slate-800/60">
                    <td className="py-2 pr-3">{t('howTo.compareKeys')}</td>
                    <td className="py-2">{t('howTo.compareKeysPro')}</td>
                  </tr>
                  <tr className="border-b border-slate-100 dark:border-slate-800/60">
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

          <Card id="howto-topic">
            <CardTitle>{t(topic.titleKey)}</CardTitle>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-slate-600 dark:text-slate-300">
              {t(topic.bodyKey)}
            </p>
            <div className="mt-4 border-t border-slate-200 pt-3 dark:border-slate-800">
              <p className="text-[11px] uppercase tracking-wide text-slate-400">{t('howTo.related')}</p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {topic.related.map((id) => {
                  const related = GUIDE_TOPICS.find((entry) => entry.id === id);
                  if (!related) return null;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setSelected(id)}
                      className="rounded-full border border-slate-200 px-2 py-0.5 text-[11px] text-indigo-600 hover:border-indigo-300 dark:border-slate-800 dark:text-indigo-300"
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

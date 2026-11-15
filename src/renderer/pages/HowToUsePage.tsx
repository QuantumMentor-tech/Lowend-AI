import { t } from '../i18n';
import { Card, CardTitle, PageHeader } from '../components/Page';

const STEPS = [
  { title: 'howTo.step1.title', body: 'howTo.step1.body' },
  { title: 'howTo.step2.title', body: 'howTo.step2.body' },
  { title: 'howTo.step3.title', body: 'howTo.step3.body' },
  { title: 'howTo.step4.title', body: 'howTo.step4.body' },
];

export default function HowToUsePage() {
  return (
    <div>
      <PageHeader title={t('page.howToUse.title')} lede={t('page.howToUse.lede')} />
      <div className="grid gap-4 sm:grid-cols-2">
        {STEPS.map((step) => (
          <Card key={step.title}>
            <CardTitle>{t(step.title)}</CardTitle>
            <p className="mt-2 text-sm leading-6 text-slate-500 dark:text-slate-400">{t(step.body)}</p>
          </Card>
        ))}
      </div>
    </div>
  );
}

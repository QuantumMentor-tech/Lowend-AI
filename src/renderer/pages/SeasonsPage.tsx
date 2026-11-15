import { t } from '../i18n';
import { EmptyState, PageHeader } from '../components/Page';

export default function SeasonsPage() {
  return (
    <div>
      <PageHeader title={t('page.seasons.title')} lede={t('page.seasons.lede')} />
      <EmptyState title={t('page.seasons.emptyTitle')} body={t('page.seasons.emptyBody')} icon="seasons" />
    </div>
  );
}

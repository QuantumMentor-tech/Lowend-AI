import { t } from '../i18n';
import { EmptyState, PageHeader } from '../components/Page';

export default function ProjectsPage() {
  return (
    <div>
      <PageHeader title={t('page.projects.title')} lede={t('page.projects.lede')} />
      <EmptyState title={t('page.projects.emptyTitle')} body={t('page.projects.emptyBody')} icon="projects" />
    </div>
  );
}

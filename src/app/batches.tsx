import { SectionGate } from '@/components/templates/section-gate';
import { useT } from '@/i18n';
import BatchesScreen from '@/screens/batches';

export default function BatchesRoute() {
  const { t } = useT();
  return (
    <SectionGate section="batches" title={t('batch.title')}>
      <BatchesScreen />
    </SectionGate>
  );
}

import { SectionGate } from '@/components/templates/section-gate';
import { useT } from '@/i18n';
import StopListScreen from '@/screens/stop-list';

export default function StopListRoute() {
  const { t } = useT();
  return (
    <SectionGate section="stoplist" title={t('stop.title')}>
      <StopListScreen />
    </SectionGate>
  );
}

import { SectionGate } from '@/components/templates/section-gate';
import { useT } from '@/i18n';
import StationSalesScreen from '@/screens/station-sales';

export default function SalesRoute() {
  const { t } = useT();
  return (
    <SectionGate section="sales" title={t('sales.title')}>
      <StationSalesScreen />
    </SectionGate>
  );
}

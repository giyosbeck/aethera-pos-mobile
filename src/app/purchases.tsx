import { SectionGate } from '@/components/templates/section-gate';
import { useT } from '@/i18n';
import PurchasesScreen from '@/screens/purchases';

export default function PurchasesRoute() {
  const { t } = useT();
  return (
    <SectionGate section="purchases" title={t('purchase.title')}>
      <PurchasesScreen />
    </SectionGate>
  );
}

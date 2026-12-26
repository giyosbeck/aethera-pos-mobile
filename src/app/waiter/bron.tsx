import { SectionGate } from '@/components/templates/section-gate';
import { useT } from '@/i18n';
import BronScreen from '@/screens/bron';

export default function BronRoute() {
  const { t } = useT();
  return (
    <SectionGate section="bron" title={t('bron.title')}>
      <BronScreen />
    </SectionGate>
  );
}

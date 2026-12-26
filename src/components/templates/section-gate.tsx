import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';

import { EmptyState } from '@/components/molecules/basics';
import { Screen } from '@/components/templates/screen';
import { useFeaturesOff, type Section } from '@/data/version';
import { useT } from '@/i18n';

/**
 * Tier 4: a screen of a section the restaurant can switch off (kassa `features_off`). The buttons that lead here are
 * hidden already; this closes the screen itself too (an old notification, a link), so nothing is asked from the kassa.
 * Not known yet → the screen as before: only a kassa that says «off» closes it.
 */
export function SectionGate({ section, title, children }: { section: Section; title: string; children: ReactNode }) {
  const { t } = useT();
  const router = useRouter();
  const off = useFeaturesOff();
  if (!off?.has(section)) return children;
  return (
    <Screen title={title} onBack={() => router.back()}>
      <EmptyState icon="block" message={t('section.off')} />
    </Screen>
  );
}

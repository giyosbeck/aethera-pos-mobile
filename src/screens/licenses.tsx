import { useRouter } from 'expo-router';

import { Card } from '@/components/molecules/basics';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import { GPL_3_TEXT } from '@/data/licenses/gpl-3.0';
import { useT } from '@/i18n';

/**
 * Sozlamalar → «Litsenziyalar». The voice order runs tinyasr on the phone (GPL-3.0-or-later, source in
 * modules/tinyasr/vendor/tinyasr): the APK carries the licence text and says where the source comes from.
 */
export default function LicensesScreen() {
  const router = useRouter();
  const { t } = useT();
  return (
    <Screen title={t('licenses.title')} onBack={() => router.back()}>
      <Card>
        <Text variant="headline">tinyasr · GPL-3.0-or-later</Text>
        <Text variant="subhead" tone="muted">
          {t('licenses.tinyasr')}
        </Text>
        <Text variant="subhead">{t('licenses.source')}</Text>
      </Card>
      <Card>
        <Text variant="headline">Silero VAD · MIT</Text>
        <Text variant="subhead" tone="muted">
          {t('licenses.silero')}
        </Text>
      </Card>
      <Card>
        <Text variant="section" tone="muted">
          GNU General Public License v3.0
        </Text>
        <Text variant="footnote" selectable>
          {GPL_3_TEXT}
        </Text>
      </Card>
    </Screen>
  );
}

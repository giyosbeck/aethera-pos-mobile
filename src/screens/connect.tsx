import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';

import { Button } from '@/components/atoms/button';
import { Chip } from '@/components/atoms/controls';
import { Input } from '@/components/atoms/input';
import { Banner } from '@/components/molecules/banner';
import { Card, HubTile } from '@/components/molecules/basics';
import { QrScanner } from '@/components/molecules/qr-scanner';
import { Row, Stack } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import { parseConnectLink, parseManualAddress, type ServerAddress } from '@/data/connect-link';
import { isApiError, isNetworkError } from '@/data/http';
import { useSession } from '@/data/session';
import { useUpdateInfo } from '@/data/updates';
import { MENU_DEVICE_SINCE } from '@/data/version';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';

/** A kassa and its code (QR or typed), or the demo, waiting for «Xodim» / «Menyu»: the code is used only then. */
type Pending = { server: ServerAddress; code: string } | 'demo';

/**
 * Pair this device with the kassa (route `/pair`, behind the sign-in's «Boshqa usul»; an older kassa without phone
 * sign-in lands here with `host` filled in): scan its QR, or type its IP and the 6-digit code; or open the demo. Then
 * one choice: staff (phone / tablet, a PIN next) or a menu device (kassa 0.1.17, no login).
 */
export default function ConnectScreen() {
  const { t, locale, setLocale } = useT();
  const router = useRouter();
  const params = useLocalSearchParams<{ host?: string }>();
  const { pair, startDemo } = useSession();
  const update = useUpdateInfo();
  const [scanning, setScanning] = useState(false);
  const [host, setHost] = useState(typeof params.host === 'string' ? params.host : '');
  const [code, setCode] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = (next: Pending | null) => {
    setError(null);
    setPending(next);
  };

  const choose = async (menu: boolean) => {
    if (!pending) return;
    setBusy(true);
    setError(null);
    try {
      await (pending === 'demo' ? startDemo(menu) : pair(pending.server, pending.code, menu));
    } catch (e) {
      // An older kassa refuses the unknown kind before it uses the code: the same code still pairs staff.
      if (menu && isApiError(e, 'bad_request')) setError(t('connect.menuOldKassa', { min: MENU_DEVICE_SINCE }));
      else setError(t('connect.failed', { reason: isNetworkError(e) ? t('connect.unreachable') : messageOf(e, t) }));
    } finally {
      setBusy(false);
    }
  };

  const onScan = (data: string) => {
    const link = parseConnectLink(data);
    if (!link) return setError(t('connect.badQr'));
    setScanning(false);
    ask({ server: link, code: link.code });
  };

  const onManual = () => {
    const server = parseManualAddress(host);
    if (!server) return setError(t('connect.badHost'));
    if (!/^\d{6}$/.test(code.trim())) return setError(t('connect.badCode'));
    ask({ server, code: code.trim() });
  };

  if (pending) {
    return (
      <Screen title={t('connect.chooseTitle')} subtitle={pending === 'demo' ? t('common.demo') : t('app.name')} onBack={busy ? undefined : () => ask(null)}>
        {error ? <Banner tone="danger" message={error} /> : null}
        <HubTile icon="people" title={t('connect.asStaff')} note={t('connect.asStaffNote')} onPress={busy ? undefined : () => void choose(false)} />
        <HubTile icon="receipt" title={t('connect.asMenu')} note={t('connect.asMenuNote')} onPress={busy ? undefined : () => void choose(true)} />
        {busy ? <Button title={t('connect.submit')} loading onPress={() => undefined} /> : null}
      </Screen>
    );
  }

  return (
    <Screen
      title={t('connect.title')}
      subtitle={t('app.name')}
      // Reached by «Boshqa usul» → back to the sign-in; reached because the kassa has no phone sign-in → no way back.
      onBack={router.canGoBack() ? () => router.back() : undefined}
      actions={
        <Row gap="xs">
          <Chip label="UZ" selected={locale === 'uz'} onPress={() => setLocale('uz')} />
          <Chip label="RU" selected={locale === 'ru'} onPress={() => setLocale('ru')} />
        </Row>
      }
    >
      <Text variant="body" tone="muted">
        {t('connect.subtitle')}
      </Text>
      {error ? <Banner tone="danger" message={error} /> : null}
      {scanning ? (
        <Stack gap="md">
          <QrScanner onScan={onScan} deniedText={t('connect.cameraDenied')} allowText={t('connect.cameraAllow')} />
          <Button title={t('common.cancel')} variant="secondary" onPress={() => setScanning(false)} />
        </Stack>
      ) : (
        <Button title={t('connect.scan')} icon="qr" size="lg" onPress={() => setScanning(true)} />
      )}
      <Card>
        <Text variant="section" tone="muted">
          {t('connect.manual')}
        </Text>
        <Input
          accessibilityLabel={t('connect.host')}
          placeholder={t('connect.host')}
          value={host}
          onChangeText={setHost}
          keyboardType="numbers-and-punctuation"
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Input
          accessibilityLabel={t('connect.code')}
          placeholder={t('connect.code')}
          value={code}
          onChangeText={setCode}
          keyboardType="number-pad"
          maxLength={6}
          large
        />
        <Button title={t('connect.submit')} onPress={onManual} />
      </Card>
      <Button title={t('connect.demo')} variant="tinted" onPress={() => ask('demo')} />
      <Text variant="caption" tone="faint" align="center">
        v{update.runtime} · {update.channel || 'dev'} · {update.label}
      </Text>
    </Screen>
  );
}

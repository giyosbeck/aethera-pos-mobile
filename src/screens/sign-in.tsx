import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { Button } from '@/components/atoms/button';
import { Chip } from '@/components/atoms/controls';
import { Input } from '@/components/atoms/input';
import { PIN_MAX, PIN_MIN } from '@/components/domain/waiter';
import { Banner } from '@/components/molecules/banner';
import { Card } from '@/components/molecules/basics';
import { Box, Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import type { ServerAddress } from '@/data/connect-link';
import { discoverWithRetry, type Found } from '@/data/discover';
import { isApiError } from '@/data/http';
import { normalizePhone } from '@/data/phone';
import { useSession } from '@/data/session';
import { useUpdateInfo } from '@/data/updates';
import { useT } from '@/i18n';
import { messageOf, signInMessageOf } from '@/i18n/errors';
import { usePlain, useSetPlain } from '@/theme/plain';

type Search = { state: 'searching' } | { state: 'found'; kassa: Found } | { state: 'none' };

const hostOf = ({ host, port }: ServerAddress) => `${host}:${port}`;

/**
 * Staff sign-in (owner 2026-12-20): phone number + PIN, no QR or code. The app finds the kassa on the restaurant Wi-Fi
 * itself (the last kassa first, then a scan). An older kassa (no `phone_login`, Namuna) → the pairing screen with its
 * address filled in. Pairing stays behind «Boshqa usul», which a restaurant can switch off (`pairing: false`: phone + PIN
 * only, owner 2026-12-20); it comes back when no kassa answers. The demo stays here.
 *
 * Plain mode (the kassa found says so, or this phone remembers it): phone, PIN and «Kirish» alone; every other way in
 * waits behind one small link. A phone that has never met a kassa shows them all while it searches, as before: nobody
 * knows yet whose phone it is, and the store reviewers' demo starts there.
 */
export default function SignInScreen() {
  const { t, locale, setLocale } = useT();
  const router = useRouter();
  const { saved, phoneLogin, startDemo } = useSession();
  const update = useUpdateInfo();
  const plain = usePlain();
  const setPlain = useSetPlain();
  const [others, setOthers] = useState(false);
  // Read once per search: the session changes on success and must not restart the scan on the way out.
  // A phone paired before `lastServer` existed still has its kassa in `server` (e.g. after a 401 `device_unknown`).
  const lastServer = useRef(saved.lastServer ?? saved.server);
  // Gone to «Boshqa usul»: an older kassa found later must not replace the screen the person is using.
  const leftForPair = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const [search, setSearch] = useState<Search>({ state: 'searching' });
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const cancel = new AbortController();
    void discoverWithRetry({ lastServer: lastServer.current, signal: cancel.signal }).then((kassa) => {
      if (cancel.signal.aborted) return;
      if (kassa) setPlain(kassa.plain);
      // No kassa on this Wi-Fi. A phone that never found one is most likely the owner's, away from the restaurant → the
      // remote sign-in (it has a way back to this search). A phone that knows a kassa (staff; the kassa PC may be off)
      // keeps the «Kassa topilmadi» card with «Qayta qidirish»; «Masofadan kirish» stays one tap away under it.
      if (!kassa) {
        if (leftForPair.current || lastServer.current) setSearch({ state: 'none' });
        else router.replace('/remote');
      } else if (kassa.phoneLogin) setSearch({ state: 'found', kassa });
      else if (leftForPair.current) setSearch({ state: 'none' });
      else router.replace({ pathname: '/pair', params: { host: hostOf(kassa.address) } });
    });
    return () => cancel.abort();
  }, [attempt, router, setPlain]);

  const retry = () => {
    leftForPair.current = false;
    setError(null);
    setSearch({ state: 'searching' });
    setAttempt(attempt + 1);
  };

  // iOS: the «Local Network» prompt (first launch) or a trip to Settings can leave both passes empty. Coming back to
  // the app with nothing found searches again by itself.
  const notFound = search.state === 'none';
  useEffect(() => {
    if (!notFound) return;
    const subscription = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      leftForPair.current = false;
      setSearch({ state: 'searching' });
      setAttempt((n) => n + 1);
    });
    return () => subscription.remove();
  }, [notFound]);

  const toPair = () => {
    leftForPair.current = true;
    router.push('/pair');
  };

  const submit = async () => {
    if (search.state !== 'found') return;
    const number = normalizePhone(phone);
    if (!number) return setError(t('signin.badPhone'));
    if (pin.length < PIN_MIN || pin.length > PIN_MAX) return setError(t('signin.badPin', { min: PIN_MIN, max: PIN_MAX }));
    setBusy(true);
    setError(null);
    try {
      await phoneLogin(search.kassa.address, number, pin);
    } catch (e) {
      setPin('');
      // The kassa has no phone sign-in after all (older build): pair with a code on the same address.
      if (isApiError(e) && e.status === 404) router.replace({ pathname: '/pair', params: { host: hostOf(search.kassa.address) } });
      else setError(signInMessageOf(e, t));
    } finally {
      setBusy(false);
    }
  };

  const demo = async () => {
    setBusy(true);
    setError(null);
    try {
      await startDemo(false);
    } catch (e) {
      setError(messageOf(e, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      title={t('signin.title')}
      subtitle={search.state === 'found' ? search.kassa.restaurant : t('app.name')}
      actions={
        <Row gap="xs">
          <Chip label="UZ" selected={locale === 'uz'} onPress={() => setLocale('uz')} />
          <Chip label="RU" selected={locale === 'ru'} onPress={() => setLocale('ru')} />
        </Row>
      }
    >
      {plain && search.state === 'none' ? null : (
        <Text variant="body" tone="muted">
          {t('signin.subtitle')}
        </Text>
      )}
      {error ? <Banner tone="danger" message={error} /> : null}
      {search.state === 'searching' ? <Banner tone="neutral" icon="search" message={t('signin.searching')} /> : null}
      {search.state === 'none' ? (
        <Card>
          <Text variant="headline">{t('signin.notFound')}</Text>
          <Text variant="body" tone="muted">
            {t('signin.wifi')}
          </Text>
          {Platform.OS === 'ios' ? (
            <Text variant="footnote" tone="muted">
              {t('signin.iosLocal')}
            </Text>
          ) : null}
          <Button title={t('signin.retry')} icon="search" onPress={retry} />
        </Card>
      ) : null}
      {search.state === 'found' ? (
        <Card>
          <Text variant="section" tone="muted">
            {t('signin.phone')}
          </Text>
          <Row gap="sm">
            <Text variant="headline">+998</Text>
            <Box flex>
              <Input
                large
                accessibilityLabel={t('signin.phone')}
                placeholder="90 123 45 67"
                keyboardType="phone-pad"
                textContentType="telephoneNumber"
                autoComplete="tel"
                maxLength={20}
                value={phone}
                onChangeText={setPhone}
              />
            </Box>
          </Row>
          {plain ? (
            <Text variant="section" tone="muted">
              {t('signin.pin')}
            </Text>
          ) : null}
          <Input
            large
            accessibilityLabel={t('signin.pin')}
            placeholder={plain ? undefined : t('signin.pin')}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={PIN_MAX}
            value={pin}
            onChangeText={(text) => setPin(text.replace(/\D/g, ''))}
          />
          <Button title={t('signin.submit')} size="lg" loading={busy} disabled={phone.trim() === '' || pin.length < PIN_MIN} onPress={() => void submit()} />
          {plain ? (
            <Text variant="body" tone="muted" align="center">
              {t('signin.pinHelp')}
            </Text>
          ) : null}
        </Card>
      ) : null}
      {plain && !others ? (
        <Button title={t('signin.other')} variant="ghost" size="sm" onPress={() => setOthers(true)} />
      ) : (
        <>
          {search.state === 'found' && !search.kassa.pairing ? null : (
            <Button title={t('signin.other')} variant="secondary" disabled={busy} onPress={toPair} />
          )}
          <Button title={t('remote.link')} icon="language" variant="secondary" disabled={busy} onPress={() => router.replace('/remote')} />
          <Button title={t('connect.demo')} variant="tinted" disabled={busy} onPress={() => void demo()} />
          <Text variant="caption" tone="faint" align="center">
            v{update.runtime} · {update.channel || 'dev'} · {update.label}
          </Text>
        </>
      )}
    </Screen>
  );
}

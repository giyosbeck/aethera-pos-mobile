import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { Button } from '@/components/atoms/button';
import { TelegramLogin } from '@/components/domain/telegram-login';
import { PIN_MAX, PIN_MIN, PinPad } from '@/components/domain/waiter';
import { Banner } from '@/components/molecules/banner';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import { keys } from '@/data/api';
import { isApiError } from '@/data/http';
import { useSession } from '@/data/session';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';
import { usePlain } from '@/theme/plain';

/** Staff PIN: 4–8 digits on a big pad, sent with ✓; the role comes back from the kassa. */
export default function LoginScreen() {
  const { t } = useT();
  const plain = usePlain();
  const { api, login, saved, forgetServer } = useSession();
  // Telegram codes (kassa 0.1.5): offered when the kassa has a bot and someone is linked; older kassas say 404.
  const loginStaff = useQuery({ queryKey: keys.loginStaff, queryFn: api.loginStaff, retry: false, staleTime: 60_000 });
  const linked = loginStaff.data?.telegram ? loginStaff.data.staff.filter((p) => p.telegram) : [];
  const [telegram, setTelegram] = useState(false);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (value: string) => {
    setBusy(true);
    setError(null);
    try {
      await login(value);
    } catch (e) {
      setPin('');
      if (isApiError(e) && e.status === 429) setError(t('login.locked'));
      else if (isApiError(e) && e.status === 401) setError(t('login.wrong'));
      else setError(messageOf(e, t));
    } finally {
      setBusy(false);
    }
  };

  const onDigit = (digit: string) => {
    if (!busy && pin.length < PIN_MAX) setPin(pin + digit);
  };
  const onSubmit = () => {
    if (!busy && pin.length >= PIN_MIN) void submit(pin);
  };

  return (
    <Screen title={t('login.title')} subtitle={saved.restaurant ?? undefined}>
      {error ? <Banner tone="danger" message={error} /> : null}
      {saved.demo ? (
        <Text variant="callout" tone="warning" align="center">
          {t('login.demoHint')}
        </Text>
      ) : null}
      <PinPad length={pin.length} busy={busy} onDigit={onDigit} onDelete={() => setPin(pin.slice(0, -1))} onSubmit={onSubmit} />
      {linked.length > 0 && !plain ? <Button title={t('login.telegram')} icon="send" variant="secondary" onPress={() => setTelegram(true)} /> : null}
      {/* One phone paired once per role left stale entries in the kassa's «Qurilmalar» (Namuna 2026-12-10). */}
      <Text variant="footnote" tone="muted" align="center">
        {t(plain ? 'signin.pinHelp' : 'login.roleHint')}
      </Text>
      <Button title={t('login.otherServer')} variant="ghost" onPress={forgetServer} />
      <TelegramLogin visible={telegram} people={linked} onClose={() => setTelegram(false)} />
    </Screen>
  );
}

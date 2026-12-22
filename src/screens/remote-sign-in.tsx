import { useRouter } from 'expo-router';
import { useEffect, useReducer, useRef, useState } from 'react';
import { BackHandler } from 'react-native';

import { Button } from '@/components/atoms/button';
import { Chip } from '@/components/atoms/controls';
import { Input } from '@/components/atoms/input';
import { PIN_MAX, PIN_MIN } from '@/components/domain/waiter';
import { Banner } from '@/components/molecules/banner';
import { Card } from '@/components/molecules/basics';
import { Box, Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import { isNetworkError } from '@/data/http';
import { normalizePhone } from '@/data/phone';
import { codeLeft, lockedFor, OTP_TRIES, resendIn, signInStep, START, type Problem, type SignInState } from '@/data/remote-sign-in';
import { useSession } from '@/data/session';
import { mss, useNow } from '@/data/signal';
import { useT, type Key } from '@/i18n';

type T = (key: Key, params?: Record<string, string | number>) => string;

const CODE_LENGTH = 6;

/** The sentence for a failed step; the cloud's own Uzbek text for every code this app has no words of its own for. */
function problemText(problem: Problem, state: SignInState, now: number, t: T): string | null {
  switch (problem.code) {
    case 'login_failed':
      return t('remote.wrong');
    case 'network':
      return t('error.network');
    case 'locked':
      // Once the lock is over the cloud's «N daqiqadan keyin» would be stale: say nothing.
      return problem.until && problem.until > now ? t('remote.locked', { time: mss(problem.until - now) }) : null;
    case 'otp_limit':
      return problem.until && problem.until > now ? t('remote.otpLimit', { time: mss(problem.until - now) }) : null;
    case 'pin_too_short':
      return t('remote.pinShort');
    case 'otp_wrong':
      return t('remote.otpWrong', { left: OTP_TRIES - (state.step === 'otp' ? state.wrong : 0) });
    case 'otp_tries':
      return t('remote.otpTries');
    case 'otp_expired':
      return t('remote.codeExpired');
    default:
      // Another wait (rate limit): the cloud's text, while it lasts.
      if (problem.until !== undefined && problem.until <= now) return null;
      return problem.message ?? t('error.generic', { message: problem.code });
  }
}

/**
 * «Masofadan kirish» (owner 2026-12-20): the super admin and a biznes egasi sign in through pos-cloud from anywhere —
 * phone + PIN, then on a new phone the 6-digit code the Aethera POS bot sends to their Telegram. Everyone else gets the
 * same «wrong phone or PIN» (the cloud does not say which accounts exist) with a line saying where staff sign in.
 * Phone and PIN stay in this screen's memory only (the resend is a new login with them).
 */
export default function RemoteSignInScreen() {
  const { t, locale, setLocale } = useT();
  const router = useRouter();
  const { remoteLogin, remoteOtp } = useSession();
  const [state, dispatch] = useReducer(signInStep, START);
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [code, setCode] = useState('');
  const [hint, setHint] = useState<string | null>(null);
  // Two taps in one frame see the same `busy`: two logins would send two Telegram codes for one challenge on screen.
  const inFlight = useRef(false);
  const formProblem = state.step === 'form' ? state.problem : null;
  const now = useNow(state.step === 'otp' || Boolean(formProblem?.until));
  const locked = lockedFor(state, now) > 0;

  // Android back on the code screen: back to the number, not out of the app.
  const onCode = state.step === 'otp';
  useEffect(() => {
    if (!onCode) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      dispatch({ type: 'back' });
      return true;
    });
    return () => sub.remove();
  }, [onCode]);

  const login = async (kind: 'submit' | 'resend', number: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    dispatch({ type: kind });
    try {
      dispatch({ type: 'answer', outcome: await remoteLogin(number, pin), now: Date.now() });
    } catch (error) {
      // A refused login clears the PIN (as the LAN sign-in does); a dropped connection keeps it for «Kirish» again.
      if (!isNetworkError(error)) setPin('');
      dispatch({ type: 'failed', error, now: Date.now() });
    } finally {
      inFlight.current = false;
    }
  };

  const submit = () => {
    if (state.step !== 'form' || state.busy || locked) return;
    const number = normalizePhone(phone);
    if (!number) return setHint(t('signin.badPhone'));
    // Only the LAN's 4–8 digits here: the cloud says itself when a PIN is too short for remote sign-in.
    if (pin.length < PIN_MIN || pin.length > PIN_MAX) return setHint(t('signin.badPin', { min: PIN_MIN, max: PIN_MAX }));
    setHint(null);
    void login('submit', number);
  };

  const resend = () => {
    const number = normalizePhone(phone);
    if (state.step !== 'otp' || state.busy || resendIn(state, Date.now()) > 0 || !number) return;
    void login('resend', number);
  };

  const verify = async () => {
    if (state.step !== 'otp' || state.busy) return;
    if (!new RegExp(`^\\d{${CODE_LENGTH}}$`).test(code)) return setHint(t('remote.badCode'));
    if (inFlight.current) return;
    inFlight.current = true;
    setHint(null);
    dispatch({ type: 'verify' });
    try {
      await remoteOtp(state.challenge, code);
      dispatch({ type: 'verified' });
    } catch (error) {
      if (!isNetworkError(error)) setCode('');
      dispatch({ type: 'failed', error, now: Date.now() });
    } finally {
      inFlight.current = false;
    }
  };

  const problem = state.step === 'done' ? null : state.problem;
  const message = hint ?? (problem ? problemText(problem, state, now, t) : null);
  const language = (
    <Row gap="xs">
      <Chip label="UZ" selected={locale === 'uz'} onPress={() => setLocale('uz')} />
      <Chip label="RU" selected={locale === 'ru'} onPress={() => setLocale('ru')} />
    </Row>
  );

  if (state.step === 'otp') {
    const left = codeLeft(state, now);
    const wait = resendIn(state, now);
    return (
      <Screen title={t('remote.otpTitle')} subtitle={t('app.name')} onBack={() => dispatch({ type: 'back' })} actions={language}>
        <Banner tone="neutral" icon="send" message={t('remote.otpSent')} />
        {message ? <Banner tone="danger" message={message} /> : null}
        <Card>
          <Input
            large
            accessibilityLabel={t('remote.code')}
            placeholder="000000"
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            maxLength={CODE_LENGTH}
            value={code}
            onChangeText={(text) => setCode(text.replace(/\D/g, ''))}
          />
          <Button
            title={t('remote.verify')}
            size="lg"
            loading={state.busy === 'verify'}
            disabled={code.length !== CODE_LENGTH || left === 0 || state.busy === 'resend'}
            onPress={() => void verify()}
          />
          <Text variant="footnote" tone={left > 0 ? 'muted' : 'warning'} tabular>
            {left > 0 ? t('remote.codeLeft', { time: mss(left) }) : t('remote.codeExpired')}
          </Text>
        </Card>
        <Button
          title={wait > 0 ? t('remote.resendIn', { time: mss(wait) }) : t('remote.resend')}
          icon="send"
          variant="secondary"
          loading={state.busy === 'resend'}
          disabled={wait > 0 || state.busy === 'verify'}
          onPress={resend}
        />
        <Button title={t('remote.back')} variant="ghost" disabled={state.busy !== null} onPress={() => dispatch({ type: 'back' })} />
      </Screen>
    );
  }

  const busy = state.step === 'form' && state.busy;
  return (
    <Screen title={t('remote.title')} subtitle={t('app.name')} actions={language}>
      <Text variant="body" tone="muted">
        {t('remote.subtitle')}
      </Text>
      {message ? <Banner tone="danger" message={message} /> : null}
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
        <Input
          large
          accessibilityLabel={t('signin.pin')}
          placeholder={t('signin.pin')}
          keyboardType="number-pad"
          secureTextEntry
          maxLength={PIN_MAX}
          value={pin}
          onChangeText={(text) => setPin(text.replace(/\D/g, ''))}
        />
        <Button
          title={t('signin.submit')}
          size="lg"
          loading={busy}
          disabled={phone.trim() === '' || pin.length < PIN_MIN || locked}
          onPress={submit}
        />
      </Card>
      <Text variant="footnote" tone="muted">
        {t('remote.who')}
      </Text>
      <Button title={t('remote.lan')} icon="search" variant="secondary" disabled={busy} onPress={() => router.replace('/connect')} />
    </Screen>
  );
}

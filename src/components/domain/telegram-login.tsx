import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import { Button } from '@/components/atoms/button';
import { Input } from '@/components/atoms/input';
import { Banner } from '@/components/molecules/banner';
import { Card } from '@/components/molecules/basics';
import { Sheet } from '@/components/molecules/sheet';
import { Text } from '@/components/primitives/text';
import type { LoginStaff } from '@/data/contract';
import { isApiError } from '@/data/http';
import { useSession } from '@/data/session';
import { roleLabel, useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';

const CODE_LENGTH = 6;

/**
 * Tier 3: sign in with a code from the restaurant's Telegram bot (kassa 0.1.5) — pick yourself, the bot sends a code,
 * type it. Only people whose Telegram is linked are listed; everyone else uses the PIN pad.
 */
export function TelegramLogin({ visible, people, onClose }: { visible: boolean; people: LoginStaff[]; onClose: () => void }) {
  const { t } = useT();
  const { api, saved, loginWithCode } = useSession();
  const [person, setPerson] = useState<LoginStaff | null>(null);
  const [code, setCode] = useState('');

  const request = useMutation({ mutationFn: (who: LoginStaff) => api.otpRequest(who.id) });
  const verify = useMutation({
    mutationFn: () => (person ? loginWithCode(person.id, code) : Promise.resolve()),
    onError: () => setCode(''),
  });
  const pick = (who: LoginStaff) => {
    setPerson(who);
    setCode('');
    verify.reset();
    request.mutate(who);
  };
  const close = () => {
    setPerson(null);
    request.reset();
    verify.reset();
    onClose();
  };
  const verifyError = verify.error
    ? isApiError(verify.error) && verify.error.status === 429
      ? t('login.locked')
      : isApiError(verify.error) && verify.error.status === 401
        ? t('login.codeWrong')
        : messageOf(verify.error, t)
    : null;

  return (
    <Sheet
      visible={visible}
      title={person ? person.name : t('login.who')}
      onClose={close}
      footer={
        person ? (
          <Button
            title={t('login.enter')}
            block
            disabled={code.length !== CODE_LENGTH || request.isPending}
            loading={verify.isPending}
            onPress={() => verify.mutate()}
          />
        ) : undefined
      }
    >
      {request.error ? <Banner tone="danger" message={messageOf(request.error, t)} /> : null}
      {verifyError ? <Banner tone="danger" message={verifyError} /> : null}
      {person ? (
        <>
          {request.isSuccess ? <Text variant="body">{t('login.codeSent', { name: person.name })}</Text> : null}
          {saved.demo ? (
            <Text variant="callout" tone="warning">
              {t('login.demoCode')}
            </Text>
          ) : null}
          <Input
            large
            accessibilityLabel={t('login.code')}
            placeholder={t('login.code')}
            keyboardType="number-pad"
            maxLength={CODE_LENGTH}
            value={code}
            onChangeText={(text) => setCode(text.replace(/\D/g, ''))}
          />
          <Button title={t('login.resend')} variant="ghost" loading={request.isPending} onPress={() => request.mutate(person)} />
        </>
      ) : (
        people.map((who) => (
          <Card key={who.id} onPress={() => pick(who)} accessibilityLabel={who.name}>
            <Text variant="headline">{who.name}</Text>
            <Text variant="footnote" tone="muted">
              {roleLabel(t, who.role)}
            </Text>
          </Card>
        ))
      )}
    </Sheet>
  );
}

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { Button } from '@/components/atoms/button';
import { Input } from '@/components/atoms/input';
import { Banner } from '@/components/molecules/banner';
import { Sheet } from '@/components/molecules/sheet';
import { Stack } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { isApiError } from '@/data/http';
import { pinDraftProblem, pinSheetMode } from '@/data/pin-change';
import { useSession } from '@/data/session';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';

const PIN_MAX = 8;
const digits = (text: string) => text.replace(/\D/g, '');

/**
 * Tier 3: change your own PIN (Sinov 2026-12-20). From Sozlamalar it opens on the form; as the after-sign-in
 * `reminder` it first asks «PIN kodingizni oʻzgartirib qoʻying» with «Oʻzgartirish» / «Keyinroq» (never forced).
 * The session learns the change only when the sheet closes, so the reminder stays up to show it went through.
 * `mandatory` (a restricted session: a manager/director on a given PIN, phone sign-in 2026-12-20): the form only, no ✕,
 * no «Keyinroq», the back key does nothing; «Chiqish» signs out and forgets the device (the last kassa is kept).
 */
export function PinChangeSheet({
  visible,
  reminder = false,
  mandatory = false,
  onClose,
}: {
  visible: boolean;
  reminder?: boolean;
  mandatory?: boolean;
  onClose: () => void;
}) {
  const { t } = useT();
  const queryClient = useQueryClient();
  const { api, pinChanged, forgetServer } = useSession();
  const [started, setStarted] = useState(false);
  const asking = reminder && !started;
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const change = useMutation({ mutationFn: () => api.changePin(current, next), onError: () => setCurrent('') });

  const problem = pinDraftProblem(current, next, repeat);
  // While typing, only say what is wrong once both new fields are filled: «short» shows as the disabled button.
  const hint = problem !== null && problem !== 'short' && repeat.length >= next.length ? t(`pin.${problem}`) : null;
  const failure = change.error
    ? isApiError(change.error) && change.error.status === 429
      ? t('login.locked')
      : isApiError(change.error) && change.error.code === 'pin_invalid'
        ? t('pin.currentWrong')
        : messageOf(change.error, t)
    : null;

  const reset = () => {
    setStarted(false);
    setCurrent('');
    setNext('');
    setRepeat('');
    change.reset();
  };

  const close = () => {
    if (change.isSuccess) {
      void pinChanged();
      // Screens that got 403 `pin_change_required` while the session was restricted load again.
      if (mandatory) void queryClient.invalidateQueries();
    }
    reset();
    onClose();
  };

  const signOut = () => {
    reset();
    void forgetServer();
  };

  return (
    <Sheet
      visible={visible}
      title={asking ? t('pin.remindTitle') : mandatory ? t('pin.requiredTitle') : t('pin.change')}
      onClose={close}
      dismissable={!mandatory || change.isSuccess}
      footer={
        asking ? (
          <Stack gap="sm">
            <Button title={t('pin.now')} icon="check" block onPress={() => setStarted(true)} />
            <Button title={t('pin.later')} variant="ghost" block onPress={close} />
          </Stack>
        ) : change.isSuccess ? (
          <Button title={t('common.close')} block onPress={close} />
        ) : (
          <Stack gap="sm">
            <Button
              title={t('common.save')}
              block
              disabled={current.length < 4 || problem !== null}
              loading={change.isPending}
              onPress={() => change.mutate()}
            />
            {mandatory ? <Button title={t('pin.signOut')} icon="logout" variant="ghost" block disabled={change.isPending} onPress={signOut} /> : null}
          </Stack>
        )
      }
    >
      {asking ? (
        <Text variant="body">{t('pin.remindBody')}</Text>
      ) : change.isSuccess ? (
        <Banner tone="success" icon="done" message={t('pin.done')} />
      ) : (
        <>
          {mandatory ? <Text variant="body">{t('pin.requiredBody')}</Text> : null}
          {failure ? <Banner tone="danger" message={failure} /> : null}
          <Input
            large
            accessibilityLabel={t('pin.current')}
            placeholder={t('pin.current')}
            keyboardType="number-pad"
            maxLength={PIN_MAX}
            secureTextEntry
            value={current}
            onChangeText={(text) => setCurrent(digits(text))}
          />
          <Input
            large
            accessibilityLabel={t('pin.new')}
            placeholder={t('pin.new')}
            keyboardType="number-pad"
            maxLength={PIN_MAX}
            secureTextEntry
            value={next}
            onChangeText={(text) => setNext(digits(text))}
          />
          <Input
            large
            invalid={hint !== null}
            accessibilityLabel={t('pin.repeat')}
            placeholder={t('pin.repeat')}
            keyboardType="number-pad"
            maxLength={PIN_MAX}
            secureTextEntry
            value={repeat}
            onChangeText={(text) => setRepeat(digits(text))}
          />
          {hint ? (
            <Text variant="callout" tone="danger">
              {hint}
            </Text>
          ) : null}
        </>
      )}
    </Sheet>
  );
}

/**
 * After a sign-in with a PIN that is still the given one: the reminder sheet, once per sign-in («Keyinroq»); for a
 * restricted session the mandatory one instead. One and the same sheet changes from the first to the second: on the PIN
 * pad the kassa's «new PIN first» answer comes while the reminder is still sliding up, and iOS shows nothing at all when
 * a sheet is taken away and another one opened in that moment (seen 2026-12-26). While it slides away it keeps its words.
 * Every sign-in gets a new sheet (`key`): digits the last person typed and left would otherwise wait in the fields, and
 * the next one could save a PIN nobody told them.
 */
export function PinReminder() {
  const { saved } = useSession();
  const [later, setLater] = useState<string | null>(null);
  const mode = saved.menu ? null : pinSheetMode(saved.staff, saved.staffToken, later);
  const [last, setLast] = useState({ mode, token: saved.staffToken });
  if (mode !== null && (mode !== last.mode || saved.staffToken !== last.token)) setLast({ mode, token: saved.staffToken });
  return (
    <PinChangeSheet
      key={last.token}
      visible={mode !== null}
      reminder={last.mode !== 'mandatory'}
      mandatory={last.mode === 'mandatory'}
      onClose={() => setLater(saved.staffToken)}
    />
  );
}

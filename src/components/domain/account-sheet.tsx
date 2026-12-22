import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Share } from 'react-native';

import { Button } from '@/components/atoms/button';
import { Input } from '@/components/atoms/input';
import { Banner } from '@/components/molecules/banner';
import { Sheet } from '@/components/molecules/sheet';
import { Text } from '@/components/primitives/text';
import { normalizePhone } from '@/data/phone';
import type { RemoteAccount } from '@/data/remote-accounts';
import { homeKeys, useCloud } from '@/data/use-cloud';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';

type Ask = 'pinReset' | 'off' | null;

/**
 * One account of the home tree (Mini App userScreen): its state and what the viewer may do — a new Telegram invite,
 * the sign-in phone, a new random PIN (an owner, by the super admin), switching the account off or on. People from a
 * kassa are managed there (Xodimlar): only the invite here. No «uning sifatida kirish» in the app (PM 2026-12-20).
 * A new PIN comes back once and stays only in this sheet's state.
 */
export function AccountSheet({ account, onClose }: { account: RemoteAccount | null; onClose: () => void }) {
  const { t } = useT();
  const queryClient = useQueryClient();
  const cloud = useCloud();
  const [ask, setAsk] = useState<Ask>(null);
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const superadmin = cloud?.remote.user.role === 'superadmin';
  const refresh = () => queryClient.invalidateQueries({ queryKey: homeKeys.all });
  const run = useMutation({
    mutationFn: async (action: 'invite' | 'pinReset' | 'toggle' | 'phone'): Promise<string | null> => {
      if (!cloud || !account) throw new Error('not remote');
      if (action === 'invite') {
        const link = await cloud.accounts.invite(account.id);
        if (link) void Share.share({ message: link }).catch(() => undefined);
        return null;
      }
      if (action === 'pinReset') {
        const pin = await cloud.home.pinReset(account.id);
        return pin ? t('account.newPin', { name: account.name, pin }) : null;
      }
      if (action === 'toggle') {
        await cloud.home.setActive(account.id, !account.active);
        return null;
      }
      const pin = await cloud.home.setPhone(account.id, normalizePhone(phone) ?? phone);
      return pin ? t('account.newPin', { name: account.name, pin }) : t('account.phoneSaved');
    },
    onSuccess: (message, action) => {
      setAsk(null);
      setNote(message);
      if (action === 'toggle') onClose();
    },
    onSettled: refresh,
  });
  const close = () => {
    setAsk(null);
    setPhone('');
    setNote(null);
    run.reset();
    onClose();
  };
  const a = account;
  const phoneOk = normalizePhone(phone) !== null;

  return (
    <Sheet visible={a !== null} title={a?.name ?? ''} onClose={close}>
      {a ? (
        <>
          <Text variant="body">{t(a.telegram ? 'account.telegramOn' : 'account.telegramOff')}</Text>
          {a.restaurantName ? (
            <Text variant="footnote" tone="muted">
              {a.restaurantName}
            </Text>
          ) : null}
          {a.fromKassa ? (
            <Text variant="footnote" tone="muted">
              {t('account.fromKassa')}
            </Text>
          ) : null}
          {a.pinInitial ? (
            <Text variant="footnote" tone="muted">
              {t('account.pinInitial')}
            </Text>
          ) : null}
          {note ? <Banner tone="success" icon="check" message={note} /> : null}
          {run.error ? <Banner tone="danger" message={messageOf(run.error, t)} /> : null}

          {a.active && !a.telegram ? (
            <Button title={t('account.invite')} icon="send" variant="secondary" loading={run.isPending && run.variables === 'invite'} onPress={() => run.mutate('invite')} />
          ) : null}
          {a.fromKassa ? null : (
            <>
              <Input
                accessibilityLabel={t('account.phone')}
                placeholder={t('account.phone')}
                keyboardType="phone-pad"
                maxLength={20}
                invalid={phone.trim() !== '' && !phoneOk}
                value={phone}
                onChangeText={setPhone}
              />
              <Button
                title={t('account.phoneSave')}
                icon="person"
                variant="secondary"
                disabled={!phoneOk}
                loading={run.isPending && run.variables === 'phone'}
                onPress={() => run.mutate('phone')}
              />
            </>
          )}
          {superadmin && a.role === 'owner' && a.active ? (
            ask === 'pinReset' ? (
              <Banner tone="warning" message={t('account.pinResetAsk', { name: a.name })} action={{ title: t('account.yes'), onPress: () => run.mutate('pinReset') }} />
            ) : (
              <Button title={t('account.pinReset')} icon="settings" variant="secondary" onPress={() => setAsk('pinReset')} />
            )
          ) : null}
          {a.fromKassa ? null : a.active ? (
            ask === 'off' ? (
              <Banner tone="danger" message={t('account.offAsk', { name: a.name })} action={{ title: t('account.yes'), onPress: () => run.mutate('toggle') }} />
            ) : (
              <Button title={t('account.off')} icon="block" variant="destructive" onPress={() => setAsk('off')} />
            )
          ) : (
            <Button title={t('account.on')} icon="check" variant="secondary" loading={run.isPending && run.variables === 'toggle'} onPress={() => run.mutate('toggle')} />
          )}
        </>
      ) : null}
    </Sheet>
  );
}

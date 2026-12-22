import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Share } from 'react-native';

import { Badge } from '@/components/atoms/badge';
import { Button } from '@/components/atoms/button';
import { IconButton } from '@/components/atoms/controls';
import { Input } from '@/components/atoms/input';
import { Banner } from '@/components/molecules/banner';
import { Card, EmptyState } from '@/components/molecules/basics';
import { Sheet } from '@/components/molecules/sheet';
import { Box, Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import { normalizePhone } from '@/data/phone';
import { cloudTransport } from '@/data/remote';
import { createAccountsApi, type NewAccount, type RemoteBusiness } from '@/data/remote-accounts';
import { useSession } from '@/data/session';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';

type Form = { kind: 'business'; name: string } | { kind: 'owner'; business: RemoteBusiness; name: string; phone: string };

/**
 * «Biznes egalari» (owner 2026-12-20, the registration chain's first step): the super admin makes a business and adds
 * its owner (name + phone) through pos-cloud. The owner's first PIN comes back once and is shown once; his Telegram
 * invite can be shared. Directors and managers are added by the owner on the kassa (Xodimlar). Remote sessions only:
 * these are cloud routes, and the cloud session is what authorises them.
 */
export default function OwnersScreen() {
  const { t } = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { saved } = useSession();
  const remote = saved.remote;
  const allowed = remote?.user.role === 'superadmin';
  const api = remote ? createAccountsApi(cloudTransport(remote)) : null;

  const businesses = useQuery({ queryKey: ['remote', 'businesses'], queryFn: () => api?.businesses() ?? [], enabled: allowed });
  const accounts = useQuery({ queryKey: ['remote', 'accounts'], queryFn: () => api?.accounts() ?? [], enabled: allowed });
  const [form, setForm] = useState<Form | null>(null);
  const [created, setCreated] = useState<NewAccount | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const save = useMutation({
    mutationFn: async (f: Form) => {
      if (!api) throw new Error('not remote');
      if (f.kind === 'business') {
        await api.addBusiness(f.name);
        return null;
      }
      return api.addOwner(f.business.id, f.name, normalizePhone(f.phone) ?? f.phone);
    },
    onSuccess: (account) => {
      setForm(null);
      setCreated(account);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['remote'] }),
  });
  const invite = useMutation({ mutationFn: (accountId: string) => (api ? api.invite(accountId) : Promise.resolve(null)) });
  const share = (link: string | null) => {
    if (link) void Share.share({ message: link }).catch(() => undefined);
  };
  const open = (f: Form) => {
    save.reset();
    setForm(f);
  };
  const refresh = () => {
    setRefreshing(true);
    void Promise.all([businesses.refetch(), accounts.refetch()]).finally(() => setRefreshing(false));
  };

  const formOk =
    form !== null && form.name.trim().length >= 2 && (form.kind === 'business' || normalizePhone(form.phone) !== null);
  const owners = (accounts.data ?? []).filter((a) => a.role === 'owner');

  return (
    <Screen
      title={t('owners.title')}
      subtitle={t('owners.subtitle')}
      onBack={() => router.back()}
      onRefresh={allowed ? refresh : undefined}
      refreshing={refreshing}
      actions={allowed ? <IconButton icon="add" label={t('owners.addBusiness')} onPress={() => open({ kind: 'business', name: '' })} /> : null}
    >
      {!allowed ? <EmptyState icon="people" message={t('owners.onlySuperadmin')} /> : null}
      {businesses.error ? <Banner tone="danger" message={messageOf(businesses.error, t)} /> : null}
      {accounts.error ? <Banner tone="warning" message={messageOf(accounts.error, t)} /> : null}
      {created ? (
        <Card>
          <Text variant="headline">{t('owners.created', { name: created.account.name })}</Text>
          {created.initialPin ? (
            <>
              <Text variant="title">{t('owners.firstPin', { pin: created.initialPin })}</Text>
              <Text variant="footnote" tone="muted">
                {t('owners.firstPinNote')}
              </Text>
            </>
          ) : null}
          {created.inviteLink ? <Button title={t('owners.shareInvite')} icon="send" variant="secondary" onPress={() => share(created.inviteLink)} /> : null}
          <Button title={t('staff.givenOk')} variant="ghost" onPress={() => setCreated(null)} />
        </Card>
      ) : null}
      {allowed && businesses.data && businesses.data.length === 0 ? <EmptyState icon="people" message={t('owners.empty')} /> : null}
      {(businesses.data ?? []).map((b) => (
        <Card key={b.id}>
          <Text variant="headline" tone={b.active ? 'default' : 'muted'}>
            {b.name}
          </Text>
          <Text variant="footnote" tone="muted">
            {b.restaurants.length > 0 ? b.restaurants.map((r) => r.name).join(' · ') : t('owners.noRestaurants')}
          </Text>
          {owners
            .filter((o) => o.businessId === b.id)
            .map((o) => (
              <Box key={o.id} gap="xxs">
                <Row gap="sm">
                  <Text variant="body" strike={!o.active} shrink className="flex-1">
                    {o.name}
                  </Text>
                  <Badge label={t(o.telegram ? 'owners.telegram' : 'owners.noTelegram')} tone={o.telegram ? 'accent' : 'warning'} />
                  {o.pinInitial ? <Badge label={t('owners.pinInitial')} tone="neutral" /> : null}
                </Row>
                {o.telegram ? null : (
                  <Button
                    title={t('owners.shareInvite')}
                    icon="send"
                    size="sm"
                    variant="ghost"
                    loading={invite.isPending && invite.variables === o.id}
                    onPress={() => invite.mutate(o.id, { onSuccess: share })}
                  />
                )}
              </Box>
            ))}
          <Button title={t('owners.addOwner')} icon="person" size="sm" variant="secondary" onPress={() => open({ kind: 'owner', business: b, name: '', phone: '' })} />
        </Card>
      ))}
      {invite.error ? <Banner tone="danger" message={messageOf(invite.error, t)} /> : null}

      <Sheet
        visible={form !== null}
        title={form?.kind === 'owner' ? t('owners.addOwnerTo', { business: form.business.name }) : t('owners.addBusiness')}
        onClose={() => setForm(null)}
        footer={<Button title={t('staff.save')} block disabled={!formOk} loading={save.isPending} onPress={() => form && save.mutate(form)} />}
      >
        {save.error ? <Banner tone="danger" message={messageOf(save.error, t)} /> : null}
        <Input
          accessibilityLabel={form?.kind === 'owner' ? t('owners.ownerName') : t('owners.businessName')}
          placeholder={form?.kind === 'owner' ? t('owners.ownerName') : t('owners.businessName')}
          value={form?.name ?? ''}
          onChangeText={(name) => form && setForm({ ...form, name })}
        />
        {form?.kind === 'owner' ? (
          <>
            <Input
              accessibilityLabel={t('owners.phone')}
              placeholder={t('owners.phone')}
              keyboardType="phone-pad"
              maxLength={20}
              invalid={form.phone.trim() !== '' && normalizePhone(form.phone) === null}
              value={form.phone}
              onChangeText={(phone) => setForm({ ...form, phone })}
            />
            <Text variant="footnote" tone="muted">
              {t('owners.ownerHint')}
            </Text>
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}

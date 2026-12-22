import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Share } from 'react-native';

import { Badge } from '@/components/atoms/badge';
import { Button } from '@/components/atoms/button';
import { Input } from '@/components/atoms/input';
import { Banner } from '@/components/molecules/banner';
import { Card, SectionTitle } from '@/components/molecules/basics';
import { Sheet } from '@/components/molecules/sheet';
import { Box, Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import { AccountSheet } from '@/components/domain/account-sheet';
import { LeaderSheet, MyPinSheet, RestaurantSheet, type LeaderRole } from '@/components/domain/cloud-sheets';
import type { HomeRestaurant } from '@/data/cloud-home';
import { normalizePhone } from '@/data/phone';
import type { NewAccount, RemoteAccount } from '@/data/remote-accounts';
import { useSession } from '@/data/session';
import { homeKeys, useCloud } from '@/data/use-cloud';
import { useT, type Key } from '@/i18n';
import { messageOf } from '@/i18n/errors';

/** `/business?id=…`: one business of the super admin's list. */
export default function BusinessScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <BusinessView id={id ?? ''} />;
}

const stateOf = (a: RemoteAccount): { label: Key; tone: 'neutral' | 'success' | 'warning' } =>
  !a.active ? { label: 'business.off', tone: 'neutral' } : a.telegram ? { label: 'business.joined', tone: 'success' } : { label: 'business.invited', tone: 'warning' };

/**
 * A business as in the Mini App: its restaurants (online dot → the restaurant's screen), its owner (super admin only,
 * with «Biznes egasini qoʻshish»), its directors and managers. `home`: the biznes egasi's own home (no back, sign-out).
 * Directors and managers are added on the restaurant's kassa (Xodimlar), so a new one is there before it is here.
 */
export function BusinessView({ id, home = false }: { id: string; home?: boolean }) {
  const { t } = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { logout } = useSession();
  const cloud = useCloud();
  const superadmin = cloud?.remote.user.role === 'superadmin';
  const detail = useQuery({ queryKey: homeKeys.business(id), queryFn: () => cloud!.home.business(id), enabled: cloud !== null && id !== '' });
  const [form, setForm] = useState<{ name: string; phone: string } | null>(null);
  const [created, setCreated] = useState<NewAccount | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [account, setAccount] = useState<RemoteAccount | null>(null);
  const [leader, setLeader] = useState<LeaderRole | null>(null);
  const [addingRestaurant, setAddingRestaurant] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);

  const addOwner = useMutation({
    mutationFn: (f: { name: string; phone: string }) => cloud!.accounts.addOwner(id, f.name, normalizePhone(f.phone) ?? f.phone),
    onSuccess: (account) => {
      setForm(null);
      setCreated(account);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: homeKeys.all }),
  });
  const invite = useMutation({ mutationFn: (accountId: string) => cloud!.accounts.invite(accountId) });
  const share = (link: string | null) => {
    if (link) void Share.share({ message: link }).catch(() => undefined);
  };
  const refresh = () => {
    setRefreshing(true);
    void detail.refetch().finally(() => setRefreshing(false));
  };
  const openRestaurant = (r: HomeRestaurant) =>
    router.push({ pathname: '/restaurant', params: { id: r.id, name: r.name, online: r.online ? '1' : '0' } });

  const accounts = detail.data?.accounts ?? [];
  const restaurants = detail.data?.restaurants ?? [];
  const of = (role: RemoteAccount['role']) => accounts.filter((a) => a.role === role);
  const formOk = form !== null && form.name.trim().length >= 2 && normalizePhone(form.phone) !== null;

  const people = (title: Key, list: RemoteAccount[]) => (
    <>
      <SectionTitle title={t(title)} />
      {list.length === 0 ? (
        <Text variant="footnote" tone="muted">
          {t('business.none')}
        </Text>
      ) : null}
      {list.map((a) => {
        const state = stateOf(a);
        const canInvite = a.active && !a.telegram;
        const meta = [a.restaurantName, a.fromKassa ? t('business.fromKassa') : null, a.pinInitial ? t('owners.pinInitial') : null].filter(Boolean).join(' · ');
        return (
          <Card key={a.id} onPress={() => setAccount(a)} accessibilityLabel={a.name}>
            <Row gap="sm">
              <Box flex gap="xxs">
                <Text variant="headline" strike={!a.active}>
                  {a.name}
                </Text>
                {meta ? (
                  <Text variant="footnote" tone="muted">
                    {meta}
                  </Text>
                ) : null}
              </Box>
              <Badge label={t(state.label)} tone={state.tone} />
            </Row>
            {canInvite ? (
              <Button
                title={t('owners.shareInvite')}
                icon="send"
                size="sm"
                variant="ghost"
                loading={invite.isPending && invite.variables === a.id}
                onPress={() => invite.mutate(a.id, { onSuccess: share })}
              />
            ) : null}
          </Card>
        );
      })}
    </>
  );

  return (
    <Screen
      title={detail.data?.name ?? t('business.subtitle')}
      subtitle={home ? t('home.owner', { name: cloud?.remote.user.name ?? '' }) : t('business.subtitle')}
      onBack={home ? undefined : () => router.back()}
      onRefresh={refresh}
      refreshing={refreshing}
      footer={home ? <Button title={t('remote.logout')} icon="logout" variant="ghost" onPress={logout} /> : undefined}
    >
      {detail.error ? <Banner tone="danger" message={messageOf(detail.error, t)} /> : null}
      {invite.error ? <Banner tone="danger" message={messageOf(invite.error, t)} /> : null}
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

      <SectionTitle title={t('business.restaurants')} />
      {detail.data && detail.data.restaurants.length === 0 ? (
        <Text variant="footnote" tone="muted">
          {t('business.noRestaurants')}
        </Text>
      ) : null}
      {(detail.data?.restaurants ?? []).map((r) => (
        <Card key={r.id} onPress={() => openRestaurant(r)} accessibilityLabel={`${r.name}, ${t(r.online ? 'business.online' : 'business.offline')}`}>
          <Row justify="space-between">
            <Text variant="headline" tone={r.online ? 'default' : 'muted'} shrink>
              {r.name}
            </Text>
            <Badge label={t(r.online ? 'restaurants.online' : 'restaurants.offline')} tone={r.online ? 'success' : 'neutral'} />
          </Row>
        </Card>
      ))}

      {superadmin ? <Button title={t('business.addRestaurant')} icon="add" variant="secondary" onPress={() => setAddingRestaurant(true)} /> : null}

      {superadmin ? (
        <>
          {people('business.owner', of('owner'))}
          <Button
            title={t('business.addOwner')}
            icon="person"
            variant="secondary"
            onPress={() => {
              addOwner.reset();
              setForm({ name: '', phone: '' });
            }}
          />
        </>
      ) : null}
      {people('business.directors', of('director'))}
      {restaurants.length > 0 ? <Button title={t('business.addDirector')} icon="person" variant="secondary" onPress={() => setLeader('admin')} /> : null}
      {people('business.managers', of('manager'))}
      {restaurants.length > 0 ? <Button title={t('business.addManager')} icon="person" variant="secondary" onPress={() => setLeader('manager')} /> : null}
      {home ? <Button title={t('home.pin')} icon="settings" variant="secondary" onPress={() => setPinOpen(true)} /> : null}

      <AccountSheet account={account} onClose={() => setAccount(null)} />
      <LeaderSheet role={leader} restaurants={restaurants} onClose={() => setLeader(null)} />
      <RestaurantSheet businessId={id} visible={addingRestaurant} onClose={() => setAddingRestaurant(false)} />
      <MyPinSheet visible={pinOpen} onClose={() => setPinOpen(false)} />

      <Sheet
        visible={form !== null}
        title={t('owners.addOwnerTo', { business: detail.data?.name ?? '' })}
        onClose={() => setForm(null)}
        footer={<Button title={t('staff.save')} block disabled={!formOk} loading={addOwner.isPending} onPress={() => form && addOwner.mutate(form)} />}
      >
        {addOwner.error ? <Banner tone="danger" message={messageOf(addOwner.error, t)} /> : null}
        <Input
          accessibilityLabel={t('owners.ownerName')}
          placeholder={t('owners.ownerName')}
          value={form?.name ?? ''}
          onChangeText={(name) => form && setForm({ ...form, name })}
        />
        <Input
          accessibilityLabel={t('owners.phone')}
          placeholder={t('owners.phone')}
          keyboardType="phone-pad"
          maxLength={20}
          invalid={form !== null && form.phone.trim() !== '' && normalizePhone(form.phone) === null}
          value={form?.phone ?? ''}
          onChangeText={(phone) => form && setForm({ ...form, phone })}
        />
        <Text variant="footnote" tone="muted">
          {t('owners.ownerHint')}
        </Text>
      </Sheet>
    </Screen>
  );
}

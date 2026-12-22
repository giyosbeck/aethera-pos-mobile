import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';

import { Badge } from '@/components/atoms/badge';
import { Button } from '@/components/atoms/button';
import { Input } from '@/components/atoms/input';
import { Banner } from '@/components/molecules/banner';
import { Card, EmptyState, HubTile, SectionTitle } from '@/components/molecules/basics';
import { MyPinSheet } from '@/components/domain/cloud-sheets';
import { Sheet } from '@/components/molecules/sheet';
import { Box, Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import { restaurantCounts } from '@/data/cloud-home';
import { parseBusinesses } from '@/data/remote-accounts';
import { useSession } from '@/data/session';
import { homeKeys, useCloud } from '@/data/use-cloud';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';
import { BusinessView } from '@/screens/business';

/**
 * The super admin's and the biznes egasi's own home (owner 2026-12-20: «super admin boʻlsam, menga xodimlarda nima
 * qizigʻi bor? … Mini Appʼdagidek»): the Telegram Mini App's tree, not the director's hub. Super admin → his businesses;
 * biznes egasi → his business. On the restaurant Wi-Fi there is no cloud session: this restaurant, and a way in through
 * the cloud for everything else. A restaurant's kassa view opens only from its own screen («Restoranni ochish»).
 */
export default function HomeScreen() {
  const { saved } = useSession();
  if (!saved.remote) return <WifiHome />;
  return saved.remote.user.role === 'superadmin' ? <SuperHome /> : <OwnerHome />;
}

function SuperHome() {
  const { t } = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { logout } = useSession();
  const cloud = useCloud();
  const businesses = useQuery({ queryKey: homeKeys.businesses, queryFn: () => cloud?.accounts.businesses() ?? [], enabled: cloud !== null });
  const [naming, setNaming] = useState<string | null>(null);
  const [pinOpen, setPinOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const add = useMutation({
    mutationFn: async (name: string) => {
      if (!cloud) throw new Error('not remote');
      return parseBusinesses({ businesses: [((await cloud.accounts.addBusiness(name)) as { business?: unknown } | null)?.business] })[0] ?? null;
    },
    onSuccess: (business) => {
      setNaming(null);
      if (business) router.push({ pathname: '/business', params: { id: business.id } });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: homeKeys.all }),
  });
  const refresh = () => {
    setRefreshing(true);
    void businesses.refetch().finally(() => setRefreshing(false));
  };
  if (!cloud) return null;

  return (
    <Screen
      title={t('app.name')}
      subtitle={t('home.superadmin', { name: cloud.remote.user.name })}
      onRefresh={refresh}
      refreshing={refreshing}
      footer={<Button title={t('remote.logout')} icon="logout" variant="ghost" onPress={logout} />}
    >
      {businesses.error ? <Banner tone="danger" message={messageOf(businesses.error, t)} /> : null}
      <SectionTitle title={t('home.businesses')} />
      {businesses.data && businesses.data.length === 0 ? <EmptyState icon="dish" message={t('home.noBusinesses')} /> : null}
      {(businesses.data ?? []).map((b) => {
        const counts = restaurantCounts(b.restaurants);
        return (
          <Card key={b.id} onPress={() => router.push({ pathname: '/business', params: { id: b.id } })} accessibilityLabel={b.name}>
            <Row justify="space-between">
              <Box flex gap="xxs">
                <Text variant="headline" tone={b.active ? 'default' : 'muted'}>
                  {b.name}
                </Text>
                <Text variant="footnote" tone="muted">
                  {t('home.counts', counts)}
                </Text>
              </Box>
              {counts.online > 0 ? <Badge label={String(counts.online)} tone="success" /> : null}
            </Row>
          </Card>
        );
      })}
      <Button
        title={t('home.newBusiness')}
        icon="add"
        variant="secondary"
        onPress={() => {
          add.reset();
          setNaming('');
        }}
      />
      <SectionTitle title={t('home.manage')} />
      <HubTile icon="people" title={t('owners.title')} note={t('owners.subtitle')} onPress={() => router.push('/owners')} />
      <HubTile icon="settings" title={t('home.pin')} note={t('home.pinNote')} onPress={() => setPinOpen(true)} />
      <HubTile icon="receipt" title={t('home.journal')} note={t('home.journalNote')} onPress={() => router.push('/journal')} />
      <MyPinSheet visible={pinOpen} onClose={() => setPinOpen(false)} />

      <Sheet
        visible={naming !== null}
        title={t('home.newBusiness')}
        onClose={() => setNaming(null)}
        footer={
          <Button
            title={t('staff.save')}
            block
            disabled={(naming ?? '').trim().length < 2}
            loading={add.isPending}
            onPress={() => naming !== null && add.mutate(naming)}
          />
        }
      >
        {add.error ? <Banner tone="danger" message={messageOf(add.error, t)} /> : null}
        <Input accessibilityLabel={t('owners.businessName')} placeholder={t('owners.businessName')} value={naming ?? ''} onChangeText={setNaming} />
      </Sheet>
    </Screen>
  );
}

/** A biznes egasi's home is his business (the cloud lists exactly one for him). */
function OwnerHome() {
  const { t } = useT();
  const { logout } = useSession();
  const cloud = useCloud();
  const businesses = useQuery({ queryKey: homeKeys.businesses, queryFn: () => cloud?.accounts.businesses() ?? [], enabled: cloud !== null });
  const mine = businesses.data?.[0] ?? null;
  if (!cloud) return null;
  if (mine) return <BusinessView id={mine.id} home />;
  return (
    <Screen
      title={t('app.name')}
      subtitle={t('home.owner', { name: cloud.remote.user.name })}
      footer={<Button title={t('remote.logout')} icon="logout" variant="ghost" onPress={logout} />}
    >
      {businesses.error ? <Banner tone="danger" message={messageOf(businesses.error, t)} /> : null}
      {businesses.data ? <EmptyState icon="dish" message={t('home.noBusiness')} /> : <Text tone="muted">{t('common.loading')}</Text>}
    </Screen>
  );
}

/** On the restaurant Wi-Fi: this restaurant (its kassa), and the cloud sign-in for every business and restaurant. */
function WifiHome() {
  const { t } = useT();
  const router = useRouter();
  const { saved, logout } = useSession();
  const staff = saved.staff;
  const name = saved.restaurant ?? t('home.thisRestaurant');
  return (
    <Screen
      title={t('app.name')}
      subtitle={t(staff?.cloud_role === 'superadmin' ? 'home.superadmin' : 'home.owner', { name: staff?.name ?? '' })}
      footer={
        <>
          <Button title={t('settings.title')} icon="settings" variant="secondary" onPress={() => router.push('/settings')} />
          <Button title={t('settings.logout')} icon="logout" variant="ghost" onPress={logout} />
        </>
      }
    >
      <SectionTitle title={t('home.thisRestaurant')} />
      <Card onPress={() => router.push({ pathname: '/restaurant', params: { name } })} accessibilityLabel={name}>
        <Row justify="space-between">
          <Text variant="headline">{name}</Text>
          <Badge label={t('restaurants.online')} tone="success" />
        </Row>
      </Card>
      <Banner tone="accent" icon="wifiOff" message={t('home.cloudNote')} stacked action={{ title: t('home.cloud'), onPress: () => router.push('/remote') }} />
    </Screen>
  );
}

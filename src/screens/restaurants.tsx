import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';

import { Badge } from '@/components/atoms/badge';
import { Button } from '@/components/atoms/button';
import { Banner } from '@/components/molecules/banner';
import { Card, EmptyState } from '@/components/molecules/basics';
import { Box, Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import type { RemoteRestaurant } from '@/data/remote';
import { useSession } from '@/data/session';
import { roleLabel, useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';

/** The cloud's list is asked again while the picker is open, so a restaurant coming online shows without a pull. */
const REFRESH_MS = 15_000;

/**
 * The remote person's restaurants (super admin: every restaurant with an agent; biznes egasi: his own). Offline ones
 * are greyed, not hidden, and can still be tried (the dot may be a few seconds old; the cloud then says why). Opened as
 * the first screen after remote sign-in, and from the hub / Sozlamalar to switch.
 */
export default function RestaurantsScreen() {
  const { t } = useT();
  const router = useRouter();
  const { saved, remoteMe, pickRestaurant, logout } = useSession();
  const remote = saved.remote;
  const me = useQuery({ queryKey: ['remote', 'me'], queryFn: remoteMe, enabled: remote !== null, refetchInterval: REFRESH_MS });
  const [opening, setOpening] = useState<string | null>(null);
  // Two taps in one frame see the same `opening`: a ref lets only the first pick through.
  const inFlight = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  if (!remote) return null;
  const user = me.data?.user ?? remote.user;
  const restaurants = me.data?.restaurants ?? remote.restaurants;
  const switching = remote.restaurantId !== null;

  const open = async (restaurant: RemoteRestaurant) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setOpening(restaurant.id);
    setError(null);
    try {
      await pickRestaurant(restaurant);
      // Switching from inside the app: back to the start of the stack. First pick: the picker is the only screen, and
      // the guard allows it under the hub too, so go there; the guard then corrects to the role's screen if it differs.
      if (switching && router.canDismiss()) router.dismissAll();
      else router.replace('/mode');
    } catch (e) {
      setError(messageOf(e, t));
    } finally {
      inFlight.current = false;
      setOpening(null);
    }
  };

  const refresh = () => {
    setRefreshing(true);
    void me.refetch().finally(() => setRefreshing(false));
  };

  return (
    <Screen
      title={t('restaurants.title')}
      subtitle={t('restaurants.who', { name: user.name, role: roleLabel(t, user.role) })}
      onBack={switching && router.canGoBack() ? () => router.back() : undefined}
      onRefresh={refresh}
      refreshing={refreshing}
      footer={
        <>
          {user.role === 'superadmin' ? (
            <Button title={t('owners.title')} icon="people" variant="secondary" disabled={opening !== null} onPress={() => router.push('/owners')} />
          ) : null}
          <Button title={t('remote.logout')} icon="logout" variant="ghost" disabled={opening !== null} onPress={logout} />
        </>
      }
    >
      {error ? <Banner tone="danger" message={error} /> : null}
      {me.error ? <Banner tone="warning" message={messageOf(me.error, t)} /> : null}
      {restaurants.length === 0 ? <EmptyState icon="dish" message={t('restaurants.empty')} /> : null}
      {restaurants.map((r) => (
        <Card key={r.id} onPress={() => void open(r)} accessibilityLabel={`${r.name}, ${t(r.online ? 'restaurants.online' : 'restaurants.offline')}`}>
          <Row justify="space-between">
            <Box flex gap="xxs">
              <Text variant="headline" tone={r.online ? 'default' : 'muted'}>
                {r.name}
              </Text>
              {opening === r.id ? (
                <Text variant="footnote" tone="muted">
                  {t('common.loading')}
                </Text>
              ) : null}
              {r.id === remote.restaurantId ? <Badge label={t('restaurants.current')} tone="accent" /> : null}
            </Box>
            <Badge label={t(r.online ? 'restaurants.online' : 'restaurants.offline')} tone={r.online ? 'success' : 'neutral'} />
          </Row>
        </Card>
      ))}
    </Screen>
  );
}

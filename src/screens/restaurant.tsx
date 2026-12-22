import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useRef, useState } from 'react';

import { Badge } from '@/components/atoms/badge';
import { Button } from '@/components/atoms/button';
import { Chip } from '@/components/atoms/controls';
import { Banner } from '@/components/molecules/banner';
import { Card, ChipRow, EmptyState, SectionTitle } from '@/components/molecules/basics';
import { Box, Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import { createApi } from '@/data/api';
import { levelTone, localDay } from '@/data/control';
import { restaurantTransport } from '@/data/remote';
import { clock } from '@/data/sales';
import { useSession } from '@/data/session';
import { detailOf } from '@/data/signal';
import { homeKeys } from '@/data/use-cloud';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';

type Params = { id?: string; name?: string; online?: string };

/** The last 7 days for the camera chips: «Bugun», «Kecha», then «18.12». */
const DAYS = [0, -1, -2, -3, -4, -5, -6];

/**
 * One restaurant from a super admin's / biznes egasi's home (Mini App restaurant screen): its camera signals by day, and
 * «Restoranni ochish» — the full kassa view (tables, orders, Xodimlar) opens only from here. Remotely (`id`) it goes
 * through the cloud relay without opening the restaurant; on the Wi-Fi (no `id`) it is the kassa this phone is on.
 */
export default function RestaurantScreen() {
  const { t } = useT();
  const router = useRouter();
  const params = useLocalSearchParams<Params>();
  const { api: lanApi, saved, pickRestaurant, openKassa } = useSession();
  const remote = saved.remote;
  const id = params.id ?? null;
  const name = params.name ?? saved.restaurant ?? '';
  const viaCloud = remote !== null && id !== null;
  const online = viaCloud ? params.online === '1' : true;
  const api = useMemo(() => (viaCloud && remote && id ? createApi(restaurantTransport(remote, id), {}) : lanApi), [viaCloud, remote, id, lanApi]);

  const [offset, setOffset] = useState(0);
  const day = localDay(offset);
  const alerts = useQuery({
    queryKey: homeKeys.alerts(id ?? 'lan', day),
    queryFn: () => api.alerts(day),
    enabled: online,
    retry: false,
  });
  const signals = (alerts.data?.alerts ?? []).filter((a) => a.kind !== 'table_seated');

  const [opening, setOpening] = useState(false);
  const inFlight = useRef(false);
  const [error, setError] = useState<string | null>(null);
  // The guard moves the screen to the kassa view as soon as the session says it is open.
  const open = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setOpening(true);
    setError(null);
    try {
      if (viaCloud && id) await pickRestaurant({ id, name, online });
      else await openKassa();
    } catch (e) {
      setError(messageOf(e, t));
    } finally {
      inFlight.current = false;
      setOpening(false);
    }
  };
  const [refreshing, setRefreshing] = useState(false);
  const refresh = () => {
    setRefreshing(true);
    void alerts.refetch().finally(() => setRefreshing(false));
  };
  const chip = (n: number) => (n === 0 ? t('restaurant.today') : n === -1 ? t('restaurant.yesterday') : `${localDay(n).slice(8)}.${localDay(n).slice(5, 7)}`);

  return (
    <Screen
      title={name}
      subtitle={t(online ? 'business.online' : 'restaurant.offline')}
      onBack={() => router.back()}
      onRefresh={online ? refresh : undefined}
      refreshing={refreshing}
      footer={<Button title={t('restaurant.open')} icon="dish" block disabled={!online} loading={opening} onPress={() => void open()} />}
    >
      {error ? <Banner tone="danger" message={error} /> : null}
      <Text variant="footnote" tone="muted">
        {t('restaurant.openNote')}
      </Text>
      {online ? (
        <>
          <SectionTitle title={t('restaurant.camera', { n: signals.length })} />
          <ChipRow>
            {DAYS.map((n) => (
              <Chip key={n} label={chip(n)} selected={offset === n} onPress={() => setOffset(n)} />
            ))}
          </ChipRow>
          {alerts.error ? <Banner tone="warning" message={messageOf(alerts.error, t)} /> : null}
          {alerts.data && signals.length === 0 ? <EmptyState icon="control" message={t('restaurant.noSignals')} /> : null}
          {signals.map((a) => (
            <Card
              key={a.id}
              onPress={() => router.push({ pathname: '/signal', params: { id: a.id, day, ...(viaCloud && id ? { rid: id } : {}) } })}
              accessibilityLabel={`${clock(a.at)} ${a.title}`}
            >
              <Row gap="sm" align="flex-start">
                <Badge label={clock(a.at)} tone={levelTone(a.level)} />
                <Box flex gap="xxs">
                  <Text variant="subhead">{a.title}</Text>
                  {detailOf(a.text) ? (
                    <Text variant="footnote" tone="muted">
                      {detailOf(a.text)}
                    </Text>
                  ) : null}
                </Box>
              </Row>
            </Card>
          ))}
        </>
      ) : (
        <EmptyState icon="wifiOff" message={t('restaurant.offline')} />
      )}
    </Screen>
  );
}

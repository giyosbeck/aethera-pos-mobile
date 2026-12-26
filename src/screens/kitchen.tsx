import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useKeepAwake } from 'expo-keep-awake';
import { useRouter } from 'expo-router';
import { useEffect, useMemo } from 'react';

import { Chip } from '@/components/atoms/controls';
import { KitchenCard } from '@/components/domain/kitchen-card';
import { Banner } from '@/components/molecules/banner';
import { ActionBar, ChipRow, EmptyState, type BarAction } from '@/components/molecules/basics';
import { Row } from '@/components/primitives/box';
import { Screen } from '@/components/templates/screen';
import { useNewOrderSound } from '@/data/alerts';
import { keys } from '@/data/api';
import { canBatch, useBatchesSupported } from '@/data/batches';
import type { QueueItem } from '@/data/contract';
import { kitchenActions, type KitchenAction } from '@/data/hub';
import { activeStations, inStations, markReady, toggleStation, toTickets } from '@/data/kitchen';
import { hasStopList } from '@/data/menu';
import { useSession } from '@/data/session';
import { modeForRole } from '@/data/session-store';
import { useSalesSupported } from '@/data/sales';
import { useStations } from '@/data/stations';
import { useFeaturesOff } from '@/data/version';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';
/** `minutes_waiting`/`late` are computed by the server at fetch time: refetch even when nothing changes. */
const QUEUE_REFRESH_MS = 15_000;

/**
 * Kitchen board (a cook's phone, or a tablet): the queue as big cards per order; one «Tayyor» per dish; red when late;
 * never sleeps.
 * A cook with a station in the kassa (shashlikchi, somsachi on their own phone) sees only it, without chips; others
 * pick stations on the device (saved there).
 */
export default function KitchenScreen() {
  useKeepAwake();
  const { t } = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { api, saved, setMode, setKitchenStations } = useSession();
  const own = saved.staff?.station ?? null;
  const chosen = activeStations(saved.staff, saved.kitchenStations);
  useNewOrderSound(chosen);

  const stations = useStations();
  const sales = useSalesSupported();
  const batches = useBatchesSupported(canBatch(saved.staff));
  const off = useFeaturesOff();
  // The restaurant switched the kitchen screen off: a manager's phone that was left on it goes back to the hub. A cook
  // stays: this is his only screen.
  const sendBack = off?.has('kitchen') === true && saved.staff !== null && modeForRole(saved.staff.role) === null;
  useEffect(() => {
    if (sendBack) void setMode(null);
  }, [sendBack, setMode]);
  const menu = useQuery({ queryKey: keys.menu, queryFn: api.menu, staleTime: 60_000 });
  const queue = useQuery({ queryKey: keys.queue('all'), queryFn: () => api.queue('all'), refetchInterval: QUEUE_REFRESH_MS });
  const tickets = useMemo(
    () => toTickets((queue.data?.items ?? []).filter((item) => inStations(item.station, chosen))),
    [queue.data, chosen],
  );

  const advance = useMutation({
    mutationFn: (item: QueueItem) => markReady(api, item),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['queue'] }),
  });

  const { label, nameOf: stationName } = stations;
  // Labelled, not bare glyphs in the header: the cooks could not tell the four icons apart (owner, Namuna 2026-12-10).
  const ACTION: Record<KitchenAction, BarAction> = {
    batches: { icon: 'batch', label: t('batch.title'), onPress: () => router.push('/batches') },
    sales: { icon: 'sales', label: t('sales.title'), onPress: () => router.push('/sales') },
    stopList: { icon: 'block', label: t('stop.title'), onPress: () => router.push('/stop-list') },
    settings: { icon: 'settings', label: t('settings.title'), onPress: () => router.push('/settings') },
  };
  const actions = kitchenActions(saved.staff, { batches, sales, stopList: menu.data ? hasStopList(menu.data) : false }, off).map(
    (a) => ACTION[a],
  );

  return (
    <Screen
      large
      scroll
      title={t('kitchen.title')}
      subtitle={own ? `${saved.staff?.name} · ${stationName(own)}` : saved.staff?.name}
      toolbar={
        <>
          <ActionBar actions={actions} />
          {own ? null : (
            <ChipRow>
              <Chip large label={t('station.all')} selected={chosen === null} onPress={() => void setKitchenStations(null)} />
              {stations.list.map((s) => (
                <Chip
                  key={s.id}
                  large
                  label={label(s)}
                  selected={chosen?.includes(s.id) ?? false}
                  onPress={() => void setKitchenStations(toggleStation(chosen, s.id)?.slice() ?? null)}
                />
              ))}
            </ChipRow>
          )}
        </>
      }
    >
      {queue.error ? <Banner tone="danger" large message={messageOf(queue.error, t)} /> : null}
      {advance.error ? <Banner tone="danger" large message={messageOf(advance.error, t)} /> : null}
      {queue.data && tickets.length === 0 ? <EmptyState icon="kitchen" message={t('kitchen.empty')} /> : null}
      <Row wrap gap="lg" align="flex-start">
        {tickets.map((ticket) => (
          <KitchenCard
            key={ticket.orderId}
            ticket={ticket}
            busyId={advance.isPending ? (advance.variables?.id ?? null) : null}
            onAdvance={(item) => advance.mutate(item)}
          />
        ))}
      </Row>
    </Screen>
  );
}

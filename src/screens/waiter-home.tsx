import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { BackHandler, useWindowDimensions } from 'react-native';

import { Button } from '@/components/atoms/button';
import { Chip, IconButton, Stepper } from '@/components/atoms/controls';
import { NotificationsOff } from '@/components/domain/notifications-off';
import { StatusBadge, TableTile, TileGrid } from '@/components/domain/waiter';
import { Banner } from '@/components/molecules/banner';
import { Card, ChipRow, EmptyState, SectionTitle } from '@/components/molecules/basics';
import { Sheet } from '@/components/molecules/sheet';
import { Box, Row, Stack } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import { useCallAlerts, useReadyAlerts, useSeatedAlerts } from '@/data/alerts';
import { keys } from '@/data/api';
import { canBook, useBronSupported } from '@/data/bron';
import { waiterOwnsCall } from '@/data/changes';
import type { Call, Order, Table } from '@/data/contract';
import { canControl } from '@/data/control';
import { cameraRefresh, hallToTell, inOrder, waitingTables, wideTiles } from '@/data/floor';
import { isApiError, isNetworkError } from '@/data/http';
import { useSession } from '@/data/session';
import { modeForRole } from '@/data/session-store';
import { useSupported } from '@/data/support';
import { SERVE_ANY_SINCE, useFeaturesOff, useKassaAtLeast } from '@/data/version';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';
import { usePlain } from '@/theme/plain';

type View = 'tables' | 'orders';

const readyCount = (orders: Order[]) => orders.reduce((n, o) => n + o.items.filter((i) => i.status === 'ready').length, 0);

/** Waiter home: the hall by zone (free/busy, bill) and «my orders» with every dish's kitchen status. */
export default function WaiterHome() {
  const { t, sum, nameOf } = useT();
  const router = useRouter();
  const { api, saved, setMode } = useSession();
  const plain = usePlain();
  // Plain mode, manager and director: back to the home page, where «Nazorat» and «Sozlamalar» have their own big rows.
  const toHome = plain && saved.staff !== null && modeForRole(saved.staff.role) === null;
  // Android's own back does what the arrow does; without this it closed the app. Only while this page is the open one.
  useFocusEffect(
    useCallback(() => {
      if (!toHome) return undefined;
      const back = BackHandler.addEventListener('hardwareBackPress', () => {
        void setMode(null);
        return true;
      });
      return () => back.remove();
    }, [toHome, setMode]),
  );
  const control = useSupported('alerts', canControl(saved.staff)); // 🎥 only where the kassa has «Nazorat»
  useKassaAtLeast(SERVE_ANY_SINCE); // read now, so an order opens with «Olib bordim» settled
  const [view, setView] = useState<View>('tables');
  const [opening, setOpening] = useState<Table | null>(null);
  // Kassa 0.1.14: a table whose bron warns asks first («Ha / Yo'q», or «Keldi» for the bron's own guests).
  const [step, setStep] = useState<'warn' | 'guests'>('guests');
  const [guests, setGuests] = useState(2);
  const bron = useBronSupported(canBook(saved.staff));
  // «Bron» switched off: a reservation still in the kassa is not shown and asks nothing when its table is opened.
  const bronOff = useFeaturesOff()?.has('bron') === true;
  const seen = (table: Table): Table => (bronOff ? { ...table, reservation: null } : table);

  useReadyAlerts((item) => ({
    title: t('ready.title', { table: item.table_name }),
    body: t('ready.body', { name: nameOf(item), qty: item.qty }),
  }));

  // Guest-tablet calls (kassa 0.1.6; older kassas answer 404 → none): mine, and tables without an order.
  const queryClient = useQueryClient();
  const myId = saved.staff?.id;
  const callText = (call: Call) => t(call.kind === 'bill' ? 'call.bill' : 'call.waiter');
  useCallAlerts(myId, (call) => ({ title: t('call.title', { table: call.table_name }), body: callText(call) }));
  useSeatedAlerts(myId, (seated) => ({ title: t('bron.seatedTitle', { table: seated.table_name }), body: seated.message }));
  const calls = useQuery({ queryKey: keys.calls, queryFn: api.openCalls, retry: false });
  const myCalls = (calls.data?.calls ?? []).filter((call) => waiterOwnsCall(call, myId));
  const callDone = useMutation({
    mutationFn: (call: Call) => api.callDone(call.id),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.calls }),
  });

  const tables = useQuery({ queryKey: keys.tables, queryFn: api.tables, refetchInterval: (query) => cameraRefresh(query.state.data) });
  const mine = useQuery({ queryKey: keys.myOrders, queryFn: api.myOrders });
  // Plain mode: known before a table opens, so a restaurant without a menu yet never shows «Taom qoʻshish» for a moment.
  useQuery({ queryKey: keys.menu, queryFn: api.menu, staleTime: 60_000, enabled: plain });
  const { width, fontScale } = useWindowDimensions();
  const wide = plain && wideTiles(tables.data, width, fontScale);
  const myOrders = mine.data?.orders ?? [];
  const ready = readyCount(myOrders);

  const goOrder = (id: string) => router.push({ pathname: '/waiter/order/[id]', params: { id } });

  const open = useMutation({
    mutationFn: (table: Table) => api.openOrder(table.id, guests),
    onSuccess: (order) => {
      setOpening(null);
      void mine.refetch();
      void tables.refetch();
      goOrder(order.id);
    },
    onError: (error) => {
      // Someone opened it a moment ago: go to that order instead of failing.
      if (isApiError(error, 'table_busy') && error.body?.order_id) {
        setOpening(null);
        goOrder(error.body.order_id);
      }
    },
  });

  // «Keldi»: the bron's own guests — the bill opens with its dishes sent to the kitchens now.
  const arrived = useMutation({
    mutationFn: (reservationId: string) => api.arrived(reservationId),
    onSuccess: ({ order }) => {
      setOpening(null);
      void mine.refetch();
      void tables.refetch();
      goOrder(order.id);
    },
  });

  const onTable = (table: Table) => {
    if (table.open_order) return goOrder(table.open_order.id);
    open.reset();
    arrived.reset();
    setStep(table.reservation?.warn ? 'warn' : 'guests');
    setGuests(Math.min(2, table.seats || 2));
    setOpening(table);
  };
  const tile = (table: Table) => (
    <TableTile key={table.id} table={table} mine={table.open_order?.waiter_id === saved.staff?.id} wide={wide} onPress={() => onTable(table)} />
  );
  const zones = inOrder(tables.data?.zones ?? []);
  // Guests nobody came to yet, above the halls: a grouped notification opens only the app, and its messages are gone.
  const waiting = waitingTables(zones);
  const warning = opening?.reservation?.warn ? opening.reservation : null;
  const openingHall = opening ? hallToTell(tables.data, opening.id) : null;
  // «Keldi» refused for something only the Bron screen fixes (a sold-out held dish, a bill on the table): say it in
  // full — the kassa's message names every dish — and send the waiter there, on the bron's day.
  const fixHint = isApiError(arrived.error, 'bron_unavailable') ? 'bron.unavailableHint' : isApiError(arrived.error, 'table_busy') ? 'bron.busyHint' : null;
  const fixInList = (day: string) => {
    setOpening(null);
    router.push({ pathname: '/waiter/bron', params: { day } });
  };

  return (
    <Screen
      title={view === 'tables' ? t('waiter.tables') : t('waiter.myOrders')}
      subtitle={saved.staff?.name}
      // Plain mode: a manager or the director came here from their home page; the arrow leads back, not Sozlamalar.
      onBack={toHome ? () => void setMode(null) : undefined}
      actions={
        toHome ? null : (
          <Row gap="sm">
            {control ? <IconButton icon="control" label={t('control.title')} onPress={() => router.push('/control')} /> : null}
            <IconButton icon="settings" label={t('settings.title')} onPress={() => router.push('/settings')} />
          </Row>
        )
      }
      toolbar={
        <ChipRow>
          <Chip label={t('waiter.tables')} icon="table" selected={view === 'tables'} onPress={() => setView('tables')} />
          <Chip
            label={ready > 0 ? `${t('waiter.myOrders')} · ${t('waiter.readyCount', { n: ready })}` : t('waiter.myOrders')}
            icon={ready > 0 ? 'bell' : 'receipt'}
            selected={view === 'orders'}
            onPress={() => setView('orders')}
          />
          {bron ? <Chip label={t('bron.title')} icon="calendar" selected={false} onPress={() => router.push('/waiter/bron')} /> : null}
        </ChipRow>
      }
    >
      <NotificationsOff />
      {myCalls.map((call) => (
        <Banner
          key={call.id}
          tone="warning"
          icon="bell"
          message={[hallToTell(tables.data, call.table_id), t('call.banner', { table: call.table_name, what: callText(call) })].filter(Boolean).join(', ')}
          action={{ title: t('call.done'), onPress: () => callDone.mutate(call) }}
        />
      ))}
      {callDone.error ? <Banner tone="danger" message={messageOf(callDone.error, t)} /> : null}
      {view === 'tables' ? (
        <>
          {/* Plain mode: the strip on top already says that there is no connection; here only where the tables went. */}
          {tables.error && !(plain && isNetworkError(tables.error)) ? <Banner tone="danger" message={messageOf(tables.error, t)} /> : null}
          {plain && isNetworkError(tables.error) && !tables.data ? <EmptyState icon="wifiOff" message={t('waiter.tablesOffline')} /> : null}
          {plain && tables.isPending ? <Text variant="body" tone="muted">{t('common.loading')}</Text> : null}
          {plain && tables.data?.zones.every((zone) => zone.tables.length === 0) ? <EmptyState icon="table" message={t('waiter.noTables')} /> : null}
          {waiting.length > 0 ? (
            <Stack gap="sm">
              <SectionTitle title={t('signal.waiting')} />
              <TileGrid wide={wide}>{waiting.map(seen).map(tile)}</TileGrid>
            </Stack>
          ) : null}
          {zones.map((zone) => (
            <Stack key={zone.id} gap="sm">
              <SectionTitle title={zone.name} />
              <TileGrid wide={wide}>{zone.tables.map(seen).map(tile)}</TileGrid>
            </Stack>
          ))}
        </>
      ) : myOrders.length === 0 ? (
        <EmptyState icon="receipt" message={t('waiter.noOrders')} />
      ) : (
        myOrders.map((order) => {
          const readyItems = order.items.filter((i) => i.status === 'ready');
          const hall = hallToTell(tables.data, order.table_id);
          return (
            <Card
              key={order.id}
              onPress={() => goOrder(order.id)}
              accessibilityLabel={`${t('order.title', { table: order.table_name })}${hall ? ` · ${hall}` : ''}`}
              className={readyItems.length > 0 ? 'border-2 border-success' : ''}
            >
              <Row justify="space-between">
                <Box shrink>
                  <Text variant="title">{t('order.title', { table: order.table_name })}</Text>
                  {hall ? (
                    <Text variant="footnote" tone="muted">
                      {hall}
                    </Text>
                  ) : null}
                </Box>
                <Text variant="headline" tabular>
                  {order.total === 0 ? t(plain ? 'waiter.busy' : 'waiter.noDishes') : sum(order.total)}
                </Text>
              </Row>
              {order.items
                .filter((i) => i.status !== 'served' && i.status !== 'void')
                .map((item) => (
                  <Row key={item.id} justify="space-between">
                    <Text variant="callout" shrink className="flex-1" numberOfLines={1}>
                      {nameOf(item)} × {item.qty}
                    </Text>
                    <StatusBadge status={item.status} />
                  </Row>
                ))}
            </Card>
          );
        })
      )}
      <Sheet
        visible={opening !== null}
        title={warning && step === 'warn' ? t('bron.warnTitle', { table: opening?.name ?? '' }) : t('waiter.openTitle', { table: opening?.name ?? '' })}
        onClose={() => setOpening(null)}
        footer={
          warning && step === 'warn' ? (
            <Stack gap="sm">
              {fixHint ? (
                <Button title={t('bron.fixInList')} icon="calendar" onPress={() => fixInList(warning.day)} block />
              ) : (
                <Button title={t('bron.arrived')} icon="people" loading={arrived.isPending} onPress={() => arrived.mutate(warning.id)} block />
              )}
              <Button title={t('bron.yes')} variant="secondary" onPress={() => setStep('guests')} block />
              <Button title={t('bron.no')} variant="ghost" onPress={() => setOpening(null)} block />
            </Stack>
          ) : (
            <Button title={t('waiter.open')} loading={open.isPending} onPress={() => opening && open.mutate(opening)} block />
          )
        }
      >
        {openingHall ? (
          <Text variant="headline" tone="muted">
            {openingHall}
          </Text>
        ) : null}
        {warning && step === 'warn' ? (
          <>
            {arrived.error ? (
              <Card className="border-2 border-danger">
                <Text variant="headline" tone="danger">
                  {t('bron.arrivedFailed')}
                </Text>
                <Text variant="callout">{messageOf(arrived.error, t)}</Text>
                {fixHint ? (
                  <Text variant="footnote" tone="muted">
                    {t(fixHint)}
                  </Text>
                ) : null}
              </Card>
            ) : null}
            <Text variant="title">{t('bron.warn', { time: warning.time, guests: warning.guests })}</Text>
            {warning.note ? <Text variant="callout">{warning.note}</Text> : null}
            <Text variant="footnote" tone="muted">
              {t('bron.by', { name: warning.created_by_name })}
            </Text>
          </>
        ) : (
          <>
            {open.error && !isApiError(open.error, 'table_busy') ? <Banner tone="danger" message={messageOf(open.error, t)} /> : null}
            <Text variant="section" tone="muted">
              {t('waiter.guests')}
            </Text>
            <Stepper value={guests} min={1} max={30} onChange={setGuests} label={t('waiter.guests')} />
            {bron && opening ? (
              <Button
                title={t('bron.book')}
                icon="calendar"
                variant="secondary"
                onPress={() => {
                  const tableId = opening.id;
                  setOpening(null);
                  router.push({ pathname: '/waiter/bron', params: { tableId } });
                }}
                block
              />
            ) : null}
          </>
        )}
      </Sheet>
    </Screen>
  );
}

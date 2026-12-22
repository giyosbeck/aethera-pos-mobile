import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';

import { Button } from '@/components/atoms/button';
import { Chip, IconButton, Stepper } from '@/components/atoms/controls';
import { StatusBadge, TableTile } from '@/components/domain/waiter';
import { Banner } from '@/components/molecules/banner';
import { Card, ChipRow, EmptyState, SectionTitle } from '@/components/molecules/basics';
import { Sheet } from '@/components/molecules/sheet';
import { Row, Stack } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import { useCallAlerts, useReadyAlerts, useSeatedAlerts } from '@/data/alerts';
import { keys } from '@/data/api';
import { canBook, useBronSupported } from '@/data/bron';
import { waiterOwnsCall } from '@/data/changes';
import type { Call, Order, Table } from '@/data/contract';
import { canControl } from '@/data/control';
import { cameraRefresh } from '@/data/floor';
import { isApiError } from '@/data/http';
import { useSession } from '@/data/session';
import { useSupported } from '@/data/support';
import { SERVE_ANY_SINCE, useKassaAtLeast } from '@/data/version';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';

type View = 'tables' | 'orders';

const readyCount = (orders: Order[]) => orders.reduce((n, o) => n + o.items.filter((i) => i.status === 'ready').length, 0);

/** Waiter home: the hall by zone (free/busy, bill) and «my orders» with every dish's kitchen status. */
export default function WaiterHome() {
  const { t, sum, nameOf } = useT();
  const router = useRouter();
  const { api, saved } = useSession();
  const control = useSupported('alerts', canControl(saved.staff)); // 🎥 only where the kassa has «Nazorat»
  useKassaAtLeast(SERVE_ANY_SINCE); // read now, so an order opens with «Olib bordim» settled
  const [view, setView] = useState<View>('tables');
  const [opening, setOpening] = useState<Table | null>(null);
  // Kassa 0.1.14: a table whose bron warns asks first («Ha / Yo'q», or «Keldi» for the bron's own guests).
  const [step, setStep] = useState<'warn' | 'guests'>('guests');
  const [guests, setGuests] = useState(2);
  const bron = useBronSupported(canBook(saved.staff));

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
  const warning = opening?.reservation?.warn ? opening.reservation : null;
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
      actions={
        <Row gap="sm">
          {control ? <IconButton icon="control" label={t('control.title')} onPress={() => router.push('/control')} /> : null}
          <IconButton icon="settings" label={t('settings.title')} onPress={() => router.push('/settings')} />
        </Row>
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
      {myCalls.map((call) => (
        <Banner
          key={call.id}
          tone="warning"
          icon="bell"
          message={t('call.banner', { table: call.table_name, what: callText(call) })}
          action={{ title: t('call.done'), onPress: () => callDone.mutate(call) }}
        />
      ))}
      {callDone.error ? <Banner tone="danger" message={messageOf(callDone.error, t)} /> : null}
      {view === 'tables' ? (
        <>
          {tables.error ? <Banner tone="danger" message={messageOf(tables.error, t)} /> : null}
          {(tables.data?.zones ?? [])
            .slice()
            .sort((a, b) => a.sort - b.sort)
            .map((zone) => (
              <Stack key={zone.id} gap="sm">
                <SectionTitle title={zone.name} />
                <Row wrap gap="sm" align="stretch">
                  {zone.tables.map((table) => (
                    <TableTile key={table.id} table={table} mine={table.open_order?.waiter_id === saved.staff?.id} onPress={() => onTable(table)} />
                  ))}
                </Row>
              </Stack>
            ))}
        </>
      ) : myOrders.length === 0 ? (
        <EmptyState icon="receipt" message={t('waiter.noOrders')} />
      ) : (
        myOrders.map((order) => {
          const readyItems = order.items.filter((i) => i.status === 'ready');
          return (
            <Card
              key={order.id}
              onPress={() => goOrder(order.id)}
              accessibilityLabel={t('order.title', { table: order.table_name })}
              className={readyItems.length > 0 ? 'border-2 border-success' : ''}
            >
              <Row justify="space-between">
                <Text variant="title">{t('order.title', { table: order.table_name })}</Text>
                <Text variant="headline" tabular>
                  {sum(order.total)}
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

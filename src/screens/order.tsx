import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';

import { Button } from '@/components/atoms/button';
import { Chip } from '@/components/atoms/controls';
import { Input } from '@/components/atoms/input';
import { FreeTable } from '@/components/domain/free-table';
import { OrderItemRow } from '@/components/domain/waiter';
import { Banner } from '@/components/molecules/banner';
import { Card, ChipRow, EmptyState } from '@/components/molecules/basics';
import { Sheet } from '@/components/molecules/sheet';
import { Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import { keys } from '@/data/api';
import type { ItemStatusRequest, OrderItem } from '@/data/contract';
import { isRemote } from '@/data/endpoint';
import { hallToTell } from '@/data/floor';
import { isMenuEmpty } from '@/data/menu';
import { menuPhotos } from '@/data/menu-photo';
import { useSession } from '@/data/session';
import { canFreeTable, canVoidItem } from '@/data/session-store';
import { OTKAZ_SINCE, SERVE_ANY_SINCE, useFreeTable, useKassaAtLeast } from '@/data/version';
import { useT, type Key } from '@/i18n';
import { messageOf } from '@/i18n/errors';
import { usePlain } from '@/theme/plain';

/** Ready-made reasons for «Bekor qilish» (a tap fills the field; it stays editable). */
const REASONS: readonly Key[] = ['order.reasonRefused', 'order.reasonMistake', 'order.reasonQuality', 'order.reasonLate'];

/** One table's order: every dish with its kitchen status, «Olib bordim» (ready ones; every unserved one on kassa 0.1.13+),
 * void with a reason (`canVoidItem`: its waiter before the cook starts it; a manager / the director also once started,
 * and on kassa 0.1.15+ once cooked — «otkaz», the guest refused it), and «Stol boʻshadi» where the phone frees tables.
 * Plain mode has no «Olib bordim» (nobody waits for that mark there); while its menu is not entered, no «Taom qoʻshish»
 * either: «Stol boʻshadi» is then the main button. */
export default function OrderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, sum, nameOf } = useT();
  const plain = usePlain();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { api, saved } = useSession();
  const [voiding, setVoiding] = useState<OrderItem | null>(null);
  const [reason, setReason] = useState('');

  const order = useQuery({ queryKey: keys.order(id), queryFn: () => api.order(id) });
  // The bill's dishes carry only `menu_item_id`: their photos come from the menu (the menu screen's cache when warm).
  const menu = useQuery({ queryKey: keys.menu, queryFn: api.menu, staleTime: 60_000 });
  // The hall beside the table's number (the tables page's cache when warm).
  const tables = useQuery({ queryKey: keys.tables, queryFn: api.tables, staleTime: 60_000 });
  const hall = order.data ? hallToTell(tables.data, order.data.table_id) : null;
  const photoOf = useMemo(() => menuPhotos(menu.data, saved), [menu.data, saved]);
  // Held until the kassa says its version: «Olib bordim» must not appear above «Bekor qilish» under a finger (it cannot
  // be undone at the kassa).
  const serveAny = useKassaAtLeast(SERVE_ANY_SINCE);
  const cookedVoid = useKassaAtLeast(OTKAZ_SINCE);
  const actions = serveAny !== undefined && cookedVoid !== undefined;
  const freeTable = useFreeTable();
  const status = useMutation({
    mutationFn: ({ itemId, body }: { itemId: string; body: ItemStatusRequest }) => api.setItemStatus(itemId, body),
    onSuccess: (updated) => {
      queryClient.setQueryData(keys.order(id), updated);
      void queryClient.invalidateQueries({ queryKey: keys.myOrders });
      setVoiding(null);
      setReason('');
    },
  });

  // Each dish gets its own reason (and no error left from another dish).
  const startVoid = (item: OrderItem) => {
    status.reset();
    setReason('');
    setVoiding(item);
  };

  const data = order.data;
  const items = data?.items ?? [];
  // The dish as the kassa has it now (the cook may move it while the sheet is open): asked again before sending.
  const liveVoiding = items.find((i) => i.id === voiding?.id) ?? voiding;
  const voidAllowed = data !== undefined && liveVoiding !== null && canVoidItem(saved.staff, data, liveVoiding, cookedVoid === true);
  // Freed by a manager, or by the morning clean-up, while this page was open: nothing here can be pressed any more.
  const ended = freeTable && data !== undefined && data.status !== 'open';
  // Not through the internet: the relay passes only the calls it knows (403 `remote_refused`), and this is not one of them.
  const canFree = data !== undefined && freeTable && !isRemote(saved) && canFreeTable(saved.staff, data);
  // Only the kassa's own «no dishes» counts: a menu not read yet, or not reachable, keeps «Taom qoʻshish».
  const noMenu = plain && isMenuEmpty(menu.data);
  // To the tables, never one page back: opened from a camera message, that is another table's page, and it looks the same.
  // The kassa may answer late, when he has left this page or opened another over it: only the page he looks at goes.
  const here = useRef(false);
  useFocusEffect(
    useCallback(() => {
      here.current = true;
      return () => {
        here.current = false;
      };
    }, []),
  );
  const toTables = () => {
    if (here.current) router.dismissTo('/waiter');
  };
  const cooked = liveVoiding?.status === 'ready' || liveVoiding?.status === 'served';

  return (
    <Screen
      title={data ? t('order.title', { table: data.table_name }) : t('common.loading')}
      subtitle={data ? [hall, t('order.guests', { n: data.guests }), data.waiter_name].filter(Boolean).join(' · ') : undefined}
      onBack={() => router.back()}
      footer={
        data && canFree && noMenu ? (
          <FreeTable order={data} main onFreed={toTables} />
        ) : data?.status === 'open' && !noMenu ? (
          <Button
            title={t('order.addDishes')}
            icon="add"
            size="lg"
            onPress={() => router.push({ pathname: '/waiter/menu/[id]', params: { id } })}
            block
          />
        ) : undefined
      }
    >
      {order.error ? <Banner tone="danger" message={messageOf(order.error, t)} /> : null}
      {status.error && !voiding ? <Banner tone="danger" message={messageOf(status.error, t)} /> : null}
      {ended ? <Banner tone="neutral" icon="table" message={t('order.freed')} /> : null}
      {data && !ended && items.length === 0 ? (
        noMenu ? (
          <EmptyState icon="table" message={t(canFree ? 'order.opened' : 'menu.empty')} />
        ) : (
          <EmptyState icon="add" message={t('order.empty')} />
        )
      ) : null}
      {items.map((item) => (
        <OrderItemRow
          key={item.id}
          item={item}
          photo={photoOf(item.menu_item_id)}
          busy={status.isPending && status.variables?.itemId === item.id}
          serveAny={serveAny === true}
          onServe={actions && !ended && !plain ? () => status.mutate({ itemId: item.id, body: { status: 'served' } }) : undefined}
          onVoid={actions && data && canVoidItem(saved.staff, data, item, cookedVoid === true) ? () => startVoid(item) : undefined}
        />
      ))}
      {data && items.length > 0 ? (
        <Card>
          {/* Without a service charge the two lines above the total only repeat it. */}
          {plain && data.service === 0 ? null : (
            <>
              <Row justify="space-between">
                <Text variant="callout" tone="muted">
                  {t('order.subtotal')}
                </Text>
                <Text variant="callout" tabular>
                  {sum(data.subtotal)}
                </Text>
              </Row>
              <Row justify="space-between">
                <Text variant="callout" tone="muted">
                  {t('order.service', { pct: data.service_pct })}
                </Text>
                <Text variant="callout" tabular>
                  {sum(data.service)}
                </Text>
              </Row>
            </>
          )}
          <Row justify="space-between">
            <Text variant="headline">{t('order.total')}</Text>
            <Text variant="headline" tabular>
              {sum(data.total)}
            </Text>
          </Row>
        </Card>
      ) : null}
      {data && canFree && !noMenu ? <FreeTable order={data} onFreed={toTables} /> : null}
      <Sheet
        visible={voiding !== null}
        title={t('order.voidTitle')}
        onClose={() => setVoiding(null)}
        footer={
          <Button
            title={t('order.void')}
            variant="destructive"
            disabled={!voidAllowed || reason.trim().length === 0}
            loading={status.isPending}
            onPress={() => liveVoiding && voidAllowed && status.mutate({ itemId: liveVoiding.id, body: { status: 'void', reason: reason.trim() } })}
            block
          />
        }
      >
        {status.error && voiding ? <Banner tone="danger" message={messageOf(status.error, t)} /> : null}
        <Text variant="headline">{voiding ? `${nameOf(voiding)} × ${voiding.qty}` : ''}</Text>
        {!voidAllowed && liveVoiding ? (
          <Text variant="callout" tone="danger">
            {t('order.voidNoLonger')}
          </Text>
        ) : cooked ? (
          <Text variant="callout" tone="warning">
            {t('order.voidCooked')}
          </Text>
        ) : liveVoiding?.status === 'started' ? (
          <Text variant="callout" tone="warning">
            {t('order.voidStarted')}
          </Text>
        ) : null}
        <ChipRow>
          {REASONS.map((key) => (
            <Chip key={key} label={t(key)} selected={reason === t(key)} onPress={() => setReason(t(key))} />
          ))}
        </ChipRow>
        <Input accessibilityLabel={t('order.voidReason')} placeholder={t('order.voidReason')} value={reason} onChangeText={setReason} />
      </Sheet>
    </Screen>
  );
}

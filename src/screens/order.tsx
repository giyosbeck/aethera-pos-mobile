import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';

import { Button } from '@/components/atoms/button';
import { Chip } from '@/components/atoms/controls';
import { Input } from '@/components/atoms/input';
import { OrderItemRow } from '@/components/domain/waiter';
import { Banner } from '@/components/molecules/banner';
import { Card, ChipRow, EmptyState } from '@/components/molecules/basics';
import { Sheet } from '@/components/molecules/sheet';
import { Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import { keys } from '@/data/api';
import type { ItemStatusRequest, OrderItem } from '@/data/contract';
import { menuPhotos } from '@/data/menu-photo';
import { useSession } from '@/data/session';
import { canVoidItem } from '@/data/session-store';
import { OTKAZ_SINCE, SERVE_ANY_SINCE, useKassaAtLeast } from '@/data/version';
import { useT, type Key } from '@/i18n';
import { messageOf } from '@/i18n/errors';

/** Ready-made reasons for «Bekor qilish» (a tap fills the field; it stays editable). */
const REASONS: readonly Key[] = ['order.reasonRefused', 'order.reasonMistake', 'order.reasonQuality', 'order.reasonLate'];

/** One table's order: every dish with its kitchen status, «Olib bordim» (ready ones; every unserved one on kassa 0.1.13+),
 * void with a reason (`canVoidItem`: its waiter before the cook starts it; a manager / the director also once started,
 * and on kassa 0.1.15+ once cooked — «otkaz», the guest refused it). */
export default function OrderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, sum, nameOf } = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { api, saved } = useSession();
  const [voiding, setVoiding] = useState<OrderItem | null>(null);
  const [reason, setReason] = useState('');

  const order = useQuery({ queryKey: keys.order(id), queryFn: () => api.order(id) });
  // The bill's dishes carry only `menu_item_id`: their photos come from the menu (the menu screen's cache when warm).
  const menu = useQuery({ queryKey: keys.menu, queryFn: api.menu, staleTime: 60_000 });
  const photoOf = useMemo(() => menuPhotos(menu.data, saved), [menu.data, saved]);
  // Held until the kassa says its version: «Olib bordim» must not appear above «Bekor qilish» under a finger (it cannot
  // be undone at the kassa).
  const serveAny = useKassaAtLeast(SERVE_ANY_SINCE);
  const cookedVoid = useKassaAtLeast(OTKAZ_SINCE);
  const actions = serveAny !== undefined && cookedVoid !== undefined;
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
  const cooked = liveVoiding?.status === 'ready' || liveVoiding?.status === 'served';

  return (
    <Screen
      title={data ? t('order.title', { table: data.table_name }) : t('common.loading')}
      subtitle={data ? `${t('order.guests', { n: data.guests })} · ${data.waiter_name}` : undefined}
      onBack={() => router.back()}
      footer={
        data?.status === 'open' ? (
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
      {data && items.length === 0 ? <EmptyState icon="add" message={t('order.empty')} /> : null}
      {items.map((item) => (
        <OrderItemRow
          key={item.id}
          item={item}
          photo={photoOf(item.menu_item_id)}
          busy={status.isPending && status.variables?.itemId === item.id}
          serveAny={serveAny === true}
          onServe={actions ? () => status.mutate({ itemId: item.id, body: { status: 'served' } }) : undefined}
          onVoid={actions && data && canVoidItem(saved.staff, data, item, cookedVoid === true) ? () => startVoid(item) : undefined}
        />
      ))}
      {data && items.length > 0 ? (
        <Card>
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
          <Row justify="space-between">
            <Text variant="headline">{t('order.total')}</Text>
            <Text variant="headline" tabular>
              {sum(data.total)}
            </Text>
          </Row>
        </Card>
      ) : null}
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

import type { ImageSourcePropType } from 'react-native';

import { Badge } from '@/components/atoms/badge';
import { Button } from '@/components/atoms/button';
import { Icon } from '@/components/atoms/icon';
import { DishThumb } from '@/components/atoms/photo';
import { Pressable } from '@/components/atoms/pressable';
import { Box, Row, Stack } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import type { ItemStatus, MenuItem, OrderItem, Table } from '@/data/contract';
import { staffSeated } from '@/data/floor';
import { useT, type Key } from '@/i18n';
import type { Tone } from '@/theme';

const STATUS_TONE: Record<ItemStatus, Tone> = { new: 'accent', started: 'warning', ready: 'success', served: 'neutral', void: 'danger' };

export function StatusBadge({ status }: { status: ItemStatus }) {
  const { t } = useT();
  return <Badge label={t(`status.${status}` as Key)} tone={STATUS_TONE[status]} />;
}

/**
 * Tier 3: one table in the hall grid — free (plain) or busy (accent, with the bill and waiter). KULRANG: where the camera
 * says staff sit there, the tile turns grey with «Xodim oʻtiribdi» (my own busy table keeps its accent).
 */
export function TableTile({ table, mine, onPress }: { table: Table; mine: boolean; onPress: () => void }) {
  const { t, sum } = useT();
  const order = table.open_order;
  // Kassa 0.1.14: a bron in its warning window shows on the table (it never locks it).
  const bron = table.reservation?.warn ? t('bron.tile', { time: table.reservation.time, guests: table.reservation.guests }) : null;
  const staff = staffSeated(table);
  const look = order && mine ? 'bg-accent' : staff ? 'bg-label-tertiary/25' : order ? 'bg-warning/15' : 'bg-surface';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${table.name} ${order ? t('waiter.busy') : t('waiter.free')}${staff ? ` · ${t('waiter.staffSeated')}` : ''}${bron ? ` · ${bron}` : ''}`}
      onPress={onPress}
      className={`min-h-table-tile w-table-tile grow justify-between rounded-lg p-md ${look}`}
    >
      <Text variant="hero" tone={order && mine ? 'onAccent' : 'default'} numberOfLines={1}>
        {table.name}
      </Text>
      {order ? (
        <Stack gap="none">
          <Text variant="headline" tone={mine ? 'onAccent' : 'warning'} tabular numberOfLines={1}>
            {sum(order.total)}
          </Text>
          <Text variant="footnote" tone={mine ? 'onAccent' : 'muted'} numberOfLines={1}>
            {order.waiter_name}
          </Text>
        </Stack>
      ) : (
        <Text variant="footnote" tone="muted">
          {t('waiter.free')} · {t('waiter.seats', { n: table.seats })}
        </Text>
      )}
      {staff ? (
        <Text variant="footnote" tone={order && mine ? 'onAccent' : 'muted'} numberOfLines={1}>
          {t('waiter.staffSeated')}
        </Text>
      ) : null}
      {bron ? (
        <Text variant="footnote" tone={order && mine ? 'onAccent' : 'warning'} numberOfLines={2}>
          {bron}
        </Text>
      ) : null}
    </Pressable>
  );
}

export type OrderItemRowProps = {
  item: OrderItem;
  busy?: boolean;
  /** Kassa 0.1.13+: «Olib bordim» on every dish not yet served, not only a ready one (the kitchen TVs only show). */
  serveAny?: boolean;
  onServe?: () => void;
  /** Given only when this person may void this dish now (`canVoidItem`: since kassa 0.1.15 a cooked one too). */
  onVoid?: () => void;
  /** The dish's photo from the menu (`menuPhotos`); null / absent = the row as before photos. */
  photo?: ImageSourcePropType | null;
};

/**
 * Tier 3: a dish of an order with its kitchen status; a ready dish stands out. «Olib bordim» on a ready dish, and from
 * kassa 0.1.13 on every dish still at the kitchen: the waiter's tap is what takes it off the kitchen TV (owner
 * 2026-12-10). It cannot be undone; only a manager / the director may still void a served dish (kassa 0.1.15 «otkaz»).
 */
export function OrderItemRow({ item, busy, serveAny, onServe, onVoid, photo }: OrderItemRowProps) {
  const { t, sum, nameOf } = useT();
  const ready = item.status === 'ready';
  const gone = item.status === 'void' || item.status === 'served';
  const atKitchen = item.status === 'new' || item.status === 'started';
  const text = (
    <Box flex shrink>
      <Text variant="headline" tone={gone ? 'faint' : 'default'} strike={item.status === 'void'}>
        {nameOf(item)} × {item.qty}
      </Text>
      <Text variant="footnote" tone="muted">
        {item.label} · {sum(item.price * item.qty)}
      </Text>
      {item.comment ? (
        <Text variant="footnote" tone="warning">
          {item.comment}
        </Text>
      ) : null}
      {item.void_reason ? (
        <Text variant="footnote" tone="danger">
          {item.void_reason}
        </Text>
      ) : null}
    </Box>
  );
  return (
    <Box radius="lg" p="lg" gap="sm" className={ready ? 'border-2 border-success bg-success/15' : 'bg-surface'}>
      <Row justify="space-between" align="flex-start">
        {photo ? (
          <Row flex shrink gap="md" align="flex-start">
            <DishThumb source={photo} label={nameOf(item)} />
            {text}
          </Row>
        ) : (
          text
        )}
        <StatusBadge status={item.status} />
      </Row>
      {onServe && (ready || (serveAny && atKitchen)) ? (
        <Button title={t('order.served')} icon="serve" variant={ready ? 'success' : 'secondary'} loading={busy} onPress={onServe} block />
      ) : null}
      {onVoid && item.status !== 'void' ? (
        <Button title={t('order.void')} size="sm" variant="destructive" disabled={busy} onPress={onVoid} />
      ) : null}
    </Box>
  );
}

/** Tier 3: a dish in the menu list — its photo when the kassa has one, name, station-free price summary, tap to choose
 * portion and quantity. A stop-listed dish (sold out) stays in the list, greyed with «Tugagan», and cannot be picked. */
export function MenuItemRow({ item, photo, onPress }: { item: MenuItem; photo?: ImageSourcePropType | null; onPress: () => void }) {
  const { t, sum, nameOf } = useT();
  const from = Math.min(...item.portions.map((p) => p.price));
  const stopped = item.stopped === true;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={stopped ? `${nameOf(item)} — ${t('menu.stopped')}` : nameOf(item)}
      onPress={onPress}
      disabled={stopped}
      className="min-h-control flex-row items-center gap-md rounded-lg bg-surface px-lg py-md"
    >
      <DishThumb source={photo ?? null} label={nameOf(item)} />
      <Box flex shrink>
        <Text variant="headline" strike={stopped}>
          {nameOf(item)}
        </Text>
        <Text variant="footnote" tone="muted" tabular>
          {item.portions.length > 1 ? `${item.portions.length} × · ` : ''}
          {sum(from)}
        </Text>
      </Box>
      {stopped ? <Badge label={t('menu.stopped')} tone="danger" /> : <Icon name="add" size="lg" tone="accent" />}
    </Pressable>
  );
}

/** Tier 3: the cart's summary bar at the bottom of the menu. */
export function CartBar({ count, total, onPress }: { count: number; total: number; onPress: () => void }) {
  const { t, sum } = useT();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t('cart.title')} onPress={onPress} className="min-h-control flex-row items-center justify-between rounded-md bg-accent px-lg py-md">
      <Row gap="sm">
        <Icon name="cart" size="md" tone="onAccent" />
        <Text variant="headline" tone="onAccent">
          {t('cart.items', { n: count })}
        </Text>
      </Row>
      <Text variant="headline" tone="onAccent" tabular>
        {sum(total)}
      </Text>
    </Pressable>
  );
}

const PIN_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'] as const;
/** The kassa accepts PINs of 4 to 8 digits. */
export const PIN_MIN = 4;
export const PIN_MAX = 8;

export type PinPadProps = { length: number; onDigit: (digit: string) => void; onDelete: () => void; onSubmit: () => void; busy?: boolean };

/** Tier 3: a big numeric PIN pad (no keyboard: faster with one thumb and works on the tablet). ✓ sends 4–8 digits. */
export function PinPad({ length, onDigit, onDelete, onSubmit, busy }: PinPadProps) {
  const dots = Math.max(PIN_MIN, length);
  return (
    <Stack gap="lg" align="center">
      <Row gap="md" accessibilityLabel={`PIN ${length}`}>
        {Array.from({ length: dots }, (_, i) => (
          <Box key={i} className={`h-md w-md rounded-full ${i < length ? 'bg-accent' : 'bg-surface-sunken'}`} />
        ))}
      </Row>
      <Row wrap gap="md" justify="center" className="max-w-page w-full">
        {PIN_KEYS.map((key) => (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityLabel={key === 'del' ? 'delete' : key === 'ok' ? 'OK' : key}
            disabled={key === 'ok' ? length < PIN_MIN || busy : false}
            onPress={() => (key === 'del' ? onDelete() : key === 'ok' ? onSubmit() : onDigit(key))}
            className={`h-kitchen-button w-kitchen-button items-center justify-center rounded-full ${key === 'ok' ? 'bg-accent' : 'bg-surface'}`}
          >
            {key === 'del' ? (
              <Icon name="backspace" size="lg" />
            ) : key === 'ok' ? (
              <Icon name="check" size="lg" tone="onAccent" />
            ) : (
              <Text variant="hero">{key}</Text>
            )}
          </Pressable>
        ))}
      </Row>
    </Stack>
  );
}

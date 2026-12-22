import { Badge } from '@/components/atoms/badge';
import { Button } from '@/components/atoms/button';
import { IconButton } from '@/components/atoms/controls';
import { Card } from '@/components/molecules/basics';
import { Box, Row, Stack } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import type { Reservation, ReservationItem } from '@/data/contract';
import { useT } from '@/i18n';
import type { Tone } from '@/theme';

const STATUS: Record<Reservation['status'], { key: 'bron.booked' | 'bron.statusArrived' | 'bron.cancelled'; tone: Tone }> = {
  booked: { key: 'bron.booked', tone: 'warning' },
  arrived: { key: 'bron.statusArrived', tone: 'success' },
  cancelled: { key: 'bron.cancelled', tone: 'neutral' },
};

export type ReservationCardProps = {
  bron: Reservation;
  /** «Keldi»: opens the bill and sends the held dishes (booked only). */
  onArrived?: () => void;
  arriving?: boolean;
  /** The booker, the cashier, a manager or the director (booked only). */
  onCancel?: () => void;
  /** Another table / day / time / guests / note (booked only). */
  onEdit?: () => void;
  /** More dishes, picked in the menu (booked only). */
  onAddDishes?: () => void;
  /** A held dish off the bron (e.g. «Keldi» said it is on the stop-list now). */
  onRemoveItem?: (item: ReservationItem) => void;
  /** Arrived: its bill. */
  onOpenBill?: () => void;
  /** Dishes on today's stop-list (only for a bron of today: «Keldi» would refuse them now). */
  soldOut?: ReadonlySet<string>;
};

/**
 * Tier 3 organism (kassa 0.1.14): one bron — time, table, guests, note, who booked; the held dishes with an estimate (the
 * bill uses the prices at «Keldi»); «Keldi», change, add dishes and cancel while booked, the bill once arrived, the reason
 * once cancelled.
 */
export function ReservationCard({ bron, onArrived, arriving, onEdit, onAddDishes, onCancel, onRemoveItem, onOpenBill, soldOut }: ReservationCardProps) {
  const { t, sum, nameOf } = useT();
  const status = STATUS[bron.status];
  const booked = bron.status === 'booked';
  return (
    <Card accessibilityLabel={`${bron.time} ${bron.table_name}`} className={bron.warn ? 'border-2 border-warning' : ''}>
      <Row justify="space-between" align="center">
        <Text variant="title" shrink className="flex-1" numberOfLines={1}>
          {bron.time} · {bron.table_name} {bron.zone_name ? `(${bron.zone_name})` : ''}
        </Text>
        <Badge label={t(status.key)} tone={status.tone} />
      </Row>
      <Text variant="callout">
        {t('waiter.guests')}: {bron.guests} · {t('bron.by', { name: bron.created_by_name })}
      </Text>
      {bron.note ? <Text variant="callout">{bron.note}</Text> : null}
      {bron.items.length === 0 ? (
        <Text variant="footnote" tone="muted">
          {t('bron.noDishes')}
        </Text>
      ) : (
        <Stack gap="xs">
          {bron.items.map((item) => (
            <Row key={item.id} justify="space-between" align="center" gap="sm">
              <Text variant="callout" shrink className="flex-1" numberOfLines={2}>
                {nameOf(item)} × {item.qty} · {item.label}
                {item.comment ? ` · ${item.comment}` : ''}
              </Text>
              {booked && soldOut?.has(item.menu_item_id) ? <Badge label={t('menu.stopped')} tone="danger" /> : null}
              {booked && onRemoveItem ? (
                <IconButton icon="close" label={t('bron.removeDish', { name: nameOf(item) })} onPress={() => onRemoveItem(item)} />
              ) : null}
            </Row>
          ))}
          <Text variant="footnote" tone="muted">
            {t('bron.estimate', { sum: sum(bron.total) })}
          </Text>
        </Stack>
      )}
      {bron.status === 'cancelled' && bron.cancel_reason ? (
        <Text variant="footnote" tone="danger">
          {t('bron.cancelledWhy', { reason: bron.cancel_reason })}
        </Text>
      ) : null}
      {booked && onArrived ? <Button title={t('bron.arrived')} icon="people" loading={arriving} onPress={onArrived} block /> : null}
      {booked && (onEdit || onAddDishes) ? (
        <Row gap="sm">
          {onEdit ? (
            <Box flex>
              <Button title={t('bron.edit')} icon="calendar" variant="secondary" onPress={onEdit} block />
            </Box>
          ) : null}
          {onAddDishes ? (
            <Box flex>
              <Button title={t('bron.addDishes')} icon="add" variant="secondary" onPress={onAddDishes} block />
            </Box>
          ) : null}
        </Row>
      ) : null}
      {booked && onCancel ? <Button title={t('bron.cancel')} icon="close" variant="ghost" onPress={onCancel} block /> : null}
      {bron.status === 'arrived' && onOpenBill ? <Button title={t('bron.openBill')} icon="receipt" variant="secondary" onPress={onOpenBill} block /> : null}
    </Card>
  );
}

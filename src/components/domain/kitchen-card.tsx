import { Button } from '@/components/atoms/button';
import { Box, Row, Stack } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import type { QueueItem } from '@/data/contract';
import type { KitchenTicket } from '@/data/kitchen';
import { useT } from '@/i18n';

export type KitchenCardProps = {
  ticket: KitchenTicket;
  busyId: string | null;
  onAdvance: (item: QueueItem) => void;
};

/**
 * Tier 3: one order's dishes on the kitchen board — table, waiter, minutes waiting, each dish with one huge «Tayyor»
 * (a ready dish leaves the board). A late ticket turns red so it is seen across the kitchen.
 * Width: 360 is the basis (three columns on a 10" tablet) and it shrinks to the screen on a phone — a fixed 360 ran
 * off the right edge of a cook's phone with the timer cut (Redmi, Namuna 2026-12-10).
 */
export function KitchenCard({ ticket, busyId, onAdvance }: KitchenCardProps) {
  const { t, nameOf } = useT();
  return (
    <Box
      radius="xl"
      p="lg"
      gap="md"
      className={`basis-kitchen-card grow shrink ${ticket.late ? 'border-4 border-danger bg-danger/15' : 'border-2 border-separator bg-surface'}`}
    >
      <Stack gap="none">
        <Row justify="space-between" align="flex-start" gap="sm">
          <Box flex shrink>
            <Text variant="kitchen-hero" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
              {ticket.tableName}
            </Text>
          </Box>
          <Stack gap="none" align="flex-end">
            <Text variant="kitchen-title" tone={ticket.late ? 'danger' : 'default'} tabular>
              {t('common.min', { n: ticket.minutes })}
            </Text>
            {ticket.late ? (
              <Text variant="kitchen-note" tone="danger">
                {t('kitchen.late')}
              </Text>
            ) : null}
          </Stack>
        </Row>
        {/* Full width under the table and timer: beside the timer a phone cut the name to «Ofitsiant: O…». */}
        <Text variant="kitchen-note" tone="muted" numberOfLines={1}>
          {t('kitchen.waiter', { name: ticket.waiterName })}
        </Text>
      </Stack>
      {ticket.items.map((item) => (
        <Stack key={item.id} gap="sm" pt="sm" className="border-t border-separator">
          <Text variant="kitchen-body">
            {item.qty} × {nameOf(item)}
            {item.label ? ` (${item.label})` : ''}
          </Text>
          {item.comment ? (
            <Text variant="kitchen-note" tone="warning">
              ⚠ {item.comment}
            </Text>
          ) : null}
          <Button
            title={t('kitchen.ready')}
            icon="done"
            variant="success"
            size="kitchen"
            loading={busyId === item.id}
            onPress={() => onAdvance(item)}
            block
          />
        </Stack>
      ))}
    </Box>
  );
}

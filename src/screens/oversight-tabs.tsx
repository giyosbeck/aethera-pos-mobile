import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { Button } from '@/components/atoms/button';
import { BillCard, BillDishRow, BillsSummaryCard, OtkazCard } from '@/components/domain/oversight';
import { Banner } from '@/components/molecules/banner';
import { EmptyState } from '@/components/molecules/basics';
import { Sheet } from '@/components/molecules/sheet';
import { Box, Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { keys } from '@/data/api';
import type { Bill } from '@/data/contract';
import { flatPages, knownOtkaz } from '@/data/oversight';
import { useSession } from '@/data/session';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';

/** «Tushum»: switching tabs back and forth does not make the kassa add up the day again for half a minute (pull-down does). */
const BILLS_STALE_MS = 30_000;

/**
 * «Tushum» tab of «Nazorat» (kassa 0.1.15): the day's takings (first page's `summary`), then each closed bill, newest
 * first, 50 at a time («Yana»). Tap a bill = its dishes, read-only (a paid bill is not changed from the phone). Asked only
 * while the tab is open: the first page makes the kassa add up the whole day.
 */
export function BillsTab({ day }: { day: string }) {
  const { t, sum } = useT();
  const { api } = useSession();
  const [open, setOpen] = useState<Bill | null>(null);
  const pages = useInfiniteQuery({
    queryKey: keys.bills(day),
    queryFn: ({ pageParam }) => api.bills(day, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
    retry: false,
    staleTime: BILLS_STALE_MS,
  });
  const bills = flatPages(pages.data?.pages, (page) => page.bills);
  const summary = pages.data?.pages[0]?.summary ?? null;
  const dishes = useQuery({
    queryKey: keys.order(open?.id ?? ''),
    queryFn: () => api.order(open?.id ?? ''),
    enabled: open !== null,
    retry: false,
  });
  const order = dishes.data;

  return (
    <Box gap="sm">
      {pages.error ? <Banner tone="danger" message={messageOf(pages.error, t)} /> : null}
      {summary ? <BillsSummaryCard summary={summary} /> : null}
      {pages.data && bills.length === 0 ? <EmptyState icon="receipt" message={t('bills.none')} /> : null}
      {bills.map((bill) => (
        <BillCard key={bill.id} bill={bill} onPress={() => setOpen(bill)} />
      ))}
      {pages.hasNextPage ? (
        <Button title={t('common.more')} variant="secondary" loading={pages.isFetchingNextPage} onPress={() => void pages.fetchNextPage()} />
      ) : null}
      <Sheet visible={open !== null} title={open ? t('bills.sheetTitle', { table: open.table }) : ''} onClose={() => setOpen(null)}>
        {dishes.error ? <Banner tone="danger" message={messageOf(dishes.error, t)} /> : null}
        {dishes.isPending ? (
          <Text variant="callout" tone="muted">
            {t('common.loading')}
          </Text>
        ) : null}
        {order?.items.map((item) => (
          <BillDishRow key={item.id} item={item} />
        ))}
        {open ? (
          <Box gap="xxs">
            <Row justify="space-between">
              <Text variant="callout" tone="muted">
                {t('order.subtotal')}
              </Text>
              <Text variant="callout" tabular>
                {sum(open.subtotal)}
              </Text>
            </Row>
            {open.discount > 0 ? (
              <Row justify="space-between">
                <Text variant="callout" tone="warning">
                  {t('bills.discountShort', { reason: open.discount_reason ?? '—' })}
                </Text>
                <Text variant="callout" tabular tone="warning">
                  −{sum(open.discount)}
                </Text>
              </Row>
            ) : null}
            <Row justify="space-between">
              <Text variant="callout" tone="muted">
                {t('order.service', { pct: open.service_pct })}
              </Text>
              <Text variant="callout" tabular>
                {sum(open.service)}
              </Text>
            </Row>
            <Row justify="space-between">
              <Text variant="headline">{t('order.total')}</Text>
              <Text variant="headline" tabular>
                {sum(open.total)}
              </Text>
            </Row>
            {open.closed_by ? (
              <Text variant="footnote" tone="muted">
                {t('bills.closedBy', { name: open.closed_by })}
              </Text>
            ) : null}
          </Box>
        ) : null}
      </Sheet>
    </Box>
  );
}

/**
 * «Otkaz» tab of «Nazorat» (kassa 0.1.15): who cancelled or discounted what that day, when and why — the kassa's audit
 * rows, newest first. A cooked dish cancelled («otkaz», the loss) stands out; actions this app does not know are skipped.
 */
export function OtkazTab({ day }: { day: string }) {
  const { t } = useT();
  const { api } = useSession();
  const pages = useInfiniteQuery({
    queryKey: keys.otkaz(day),
    queryFn: ({ pageParam }) => api.otkaz(day, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
    retry: false,
  });
  const rows = knownOtkaz(flatPages(pages.data?.pages, (page) => page.items));
  return (
    <Box gap="sm">
      {pages.error ? <Banner tone="danger" message={messageOf(pages.error, t)} /> : null}
      {pages.data && rows.length === 0 && !pages.hasNextPage ? <EmptyState icon="check" message={t('otkaz.none')} /> : null}
      {rows.map(({ row, kind }) => (
        <OtkazCard key={row.id} row={row} kind={kind} />
      ))}
      {pages.hasNextPage ? (
        <Button title={t('common.more')} variant="secondary" loading={pages.isFetchingNextPage} onPress={() => void pages.fetchNextPage()} />
      ) : null}
    </Box>
  );
}

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { Button } from '@/components/atoms/button';
import { playSuccess } from '@/components/atoms/pressable';
import { Banner } from '@/components/molecules/banner';
import { Sheet } from '@/components/molecules/sheet';
import { Text } from '@/components/primitives/text';
import { keys } from '@/data/api';
import { cartCount } from '@/data/cart';
import { useCart } from '@/data/cart-store';
import type { Order } from '@/data/contract';
import { useSession } from '@/data/session';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';
import { usePlain } from '@/theme/plain';

/** The bill to end. A camera message knows no dishes: its question then says nothing about them. */
type Bill = Pick<Order, 'id' | 'table_name'> & Partial<Pick<Order, 'items'>>;

/** Dishes sent but neither taken to the table nor cancelled. */
const unservedOf = ({ items = [] }: Bill) => items.filter((i) => i.status !== 'served' && i.status !== 'void').length;

/**
 * Tier 3: «Stol boʻshadi» with its one question (kassa `free_table`, Sinov 2026-12-26: no kassa screen there, so
 * the waiter ends the bill himself). Dishes not marked «Olib bordim» do not stop him; the question says how many (not in
 * plain mode, which has no «Olib bordim»). `main`: the page's one main button, where the restaurant has no menu yet.
 * The kassa answers a repeated press with the same bill, so after a lost answer pressing again is safe. Dishes picked for
 * this table and not sent go with it: the question says how many. While the kassa is asked the question cannot be closed.
 */
export function FreeTable({ order, main, onFreed }: { order: Bill; main?: boolean; onFreed?: () => void }) {
  const { t } = useT();
  const plain = usePlain();
  const queryClient = useQueryClient();
  const { api } = useSession();
  const { cart, clear } = useCart(order.id);
  const [asking, setAsking] = useState(false);
  const free = useMutation({
    mutationFn: () => api.freeTable(order.id),
    onSuccess: (freed) => {
      playSuccess();
      clear();
      queryClient.setQueryData(keys.order(order.id), freed);
      void queryClient.invalidateQueries({ queryKey: keys.myOrders });
      void queryClient.invalidateQueries({ queryKey: keys.tables });
      setAsking(false);
      onFreed?.();
    },
  });
  const unserved = plain ? 0 : unservedOf(order);
  const unsent = cartCount(cart);
  const ask = () => {
    free.reset();
    setAsking(true);
  };

  return (
    <>
      <Button title={t('order.free')} icon="table" variant={main ? 'primary' : 'secondary'} size={main ? 'lg' : 'md'} onPress={ask} block />
      <Sheet
        visible={asking}
        title={t('order.freeTitle', { table: order.table_name })}
        onClose={() => setAsking(false)}
        dismissable={!free.isPending}
        footer={<Button title={t('order.freeYes')} size="lg" loading={free.isPending} onPress={() => free.mutate()} block />}
      >
        {free.error ? <Banner tone="danger" message={messageOf(free.error, t)} /> : null}
        <Text variant="body">{t('order.freeHint')}</Text>
        {unsent > 0 ? (
          <Text variant="body" tone="warning">
            {t('order.freeUnsent', { n: unsent })}
          </Text>
        ) : null}
        {unserved > 0 ? (
          <Text variant="body" tone="warning">
            {t('order.freeUnserved', { n: unserved })}
          </Text>
        ) : null}
      </Sheet>
    </>
  );
}

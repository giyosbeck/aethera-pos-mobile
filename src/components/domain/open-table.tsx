import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { Button } from '@/components/atoms/button';
import { Stepper } from '@/components/atoms/controls';
import { Banner } from '@/components/molecules/banner';
import { Sheet } from '@/components/molecules/sheet';
import { Text } from '@/components/primitives/text';
import { keys } from '@/data/api';
import type { Table } from '@/data/contract';
import { isApiError } from '@/data/http';
import { useSession } from '@/data/session';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';

/**
 * Tier 3: a free table's one question (how many guests) and «Stolni ochish», for a page that names one table (a camera
 * message). The hall itself keeps its own sheet: there a bron may ask first.
 */
export function OpenTableSheet({ table, visible, onClose, onOpened }: { table: Table; visible: boolean; onClose: () => void; onOpened: (orderId: string) => void }) {
  const { t } = useT();
  const queryClient = useQueryClient();
  const { api } = useSession();
  const [guests, setGuests] = useState(2);
  const opened = (orderId: string) => {
    void queryClient.invalidateQueries({ queryKey: keys.myOrders });
    void queryClient.invalidateQueries({ queryKey: keys.tables });
    onOpened(orderId);
  };
  const open = useMutation({
    mutationFn: () => api.openOrder(table.id, guests),
    onSuccess: (order) => opened(order.id),
    // Someone opened it a moment ago: go to that order instead of failing.
    onError: (error) => {
      if (isApiError(error, 'table_busy') && error.body?.order_id) opened(error.body.order_id);
    },
  });
  return (
    <Sheet
      visible={visible}
      title={t('waiter.openTitle', { table: table.name })}
      onClose={onClose}
      footer={<Button title={t('waiter.open')} size="lg" loading={open.isPending} onPress={() => open.mutate()} block />}
    >
      {open.error && !isApiError(open.error, 'table_busy') ? <Banner tone="danger" message={messageOf(open.error, t)} /> : null}
      <Text variant="section" tone="muted">
        {t('waiter.guests')}
      </Text>
      <Stepper value={guests} min={1} max={30} onChange={setGuests} label={t('waiter.guests')} />
    </Sheet>
  );
}

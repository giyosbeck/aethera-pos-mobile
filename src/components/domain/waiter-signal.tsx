import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';

import { Button } from '@/components/atoms/button';
import { FreeTable } from '@/components/domain/free-table';
import { OpenTableSheet } from '@/components/domain/open-table';
import { Card } from '@/components/molecules/basics';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import { keys } from '@/data/api';
import { clock } from '@/data/sales';
import { useSession } from '@/data/session';
import { useNow } from '@/data/signal';
import { useFreeTable } from '@/data/version';
import { hasEarlierBill, seatedBefore, tableNamed, waitOf } from '@/data/waiter-signal';
import { useT } from '@/i18n';

/**
 * Tier 3: a waiter's page of a camera message (PM 2026-12-26: «one plain sentence, one button, never a dead end»):
 * which table, how long the guests have waited, go there — and the button that opens that table. The sentence comes
 * from the notification itself, so it stands with the kassa unreachable too. No GIF (owner: managers and directors
 * only). New guests at a table whose last bill he forgot to end: first «Stol boʻshadi», then the table opens as any free
 * one — their dishes must not join the earlier guests' bill.
 */
export function WaiterSignal({ table: name, at, seated, onBack }: { table: string; at: string; seated: boolean; onBack: () => void }) {
  const { t } = useT();
  const router = useRouter();
  const { api, saved } = useSession();
  const [opening, setOpening] = useState(false);
  const tables = useQuery({ queryKey: keys.tables, queryFn: api.tables });
  const since = Date.parse(at);
  const now = useNow(Number.isFinite(since), 5000);
  const table = tableNamed(tables.data, name);
  const order = table?.open_order ?? null;
  const mine = order !== null && order.waiter_id === saved.staff?.id;
  // A notification without a time (an older one in the tray) can only say that guests wait.
  const wait = Number.isFinite(since) ? waitOf(table, since, seatedBefore(name, since), now) : null;
  const came = wait?.state === 'came';
  const freeTable = useFreeTable();
  const earlier = freeTable && seated && mine && wait?.state === 'waiting' && hasEarlierBill(table, since);

  const sentence = () => {
    if (came) return mine ? t('signal.cameMe') : t('signal.cameWho', { name: order?.waiter_name ?? '' });
    if (wait?.state === 'old') return t('signal.waitOld', { time: clock(at) });
    if (earlier) return t('signal.earlier');
    if (seated) return t('signal.greet');
    if (wait?.state !== 'waiting' || wait.minutes < 1) return t('signal.waitNow');
    return t(wait.since === 'seated' ? 'signal.waitSince' : 'signal.waitAtLeast', { n: wait.minutes });
  };

  const toOrder = (id: string) => router.replace({ pathname: '/waiter/order/[id]', params: { id } });
  const action = mine
    ? { title: t('signal.toOrder'), onPress: () => toOrder(order.id) }
    : table && !order
      ? { title: t('waiter.open'), onPress: () => setOpening(true) }
      : { title: t('signal.toTables'), onPress: () => router.dismissTo('/waiter') };

  return (
    <Screen
      title={t(came ? 'signal.served' : seated || name === '' || wait?.state === 'old' ? 'signal.title' : 'signal.waiting')}
      onBack={onBack}
      footer={
        earlier ? (
          <FreeTable key={order.id} order={{ id: order.id, table_name: name }} main />
        ) : (
          <Button title={action.title} icon="table" size="lg" onPress={action.onPress} block />
        )
      }
    >
      <Card>
        {name ? <Text variant="hero">{name}</Text> : null}
        <Text variant="title" tone={came ? 'success' : 'default'}>
          {sentence()}
        </Text>
      </Card>
      {table && !order ? (
        <OpenTableSheet
          table={table}
          visible={opening}
          onClose={() => setOpening(false)}
          onOpened={(id) => {
            setOpening(false);
            toOrder(id);
          }}
        />
      ) : null}
    </Screen>
  );
}

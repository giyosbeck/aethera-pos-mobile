import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';

import { Button } from '@/components/atoms/button';
import { Chip } from '@/components/atoms/controls';
import { Input } from '@/components/atoms/input';
import { StockRow, StockSummary } from '@/components/domain/station-sales';
import { Banner } from '@/components/molecules/banner';
import { ChipRow, SectionTitle } from '@/components/molecules/basics';
import { Sheet } from '@/components/molecules/sheet';
import { Box, Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import { keys } from '@/data/api';
import type { StockItem, StockMode } from '@/data/contract';
import { isApiError } from '@/data/http';
import { canSell, parseCount } from '@/data/sales';
import { useSession } from '@/data/session';
import { useStations } from '@/data/stations';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';

const MAX_PIECES = 100_000;

/**
 * «Sotuv» (kassa 0.1.5) for the shashlikchi / somsachi on their own phone, and for the till: the morning «bor son» per
 * dish, more trays (+N), what was sold through the kassa, what is left and the evening count. The station takes no
 * money: every sale, hall or takeaway, is a kassa check (owner, 2026-12-10). A cook with a station sees only it.
 */
export default function StationSalesScreen() {
  const { t } = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { api, saved } = useSession();
  const stations = useStations();
  const own = saved.staff?.station ?? null;
  const [picked, setPicked] = useState('all');
  const station = own ?? picked;

  // A waiter reaching this route (deep link) gets an empty screen, not stock buttons the kassa would refuse.
  const allowed = canSell(saved.staff);
  const stock = useQuery({ queryKey: keys.stock(station), queryFn: () => api.stock(station), retry: false, enabled: allowed });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['stock'] });

  // «Bor son» sheet: one number, then ertalabgi «bor son» / «+ qoʻshish» / kechki sanash.
  const [editing, setEditing] = useState<StockItem | null>(null);
  const [number, setNumber] = useState('');
  const stockChange = useMutation({
    mutationFn: ({ item, mode, qty }: { item: StockItem; mode: StockMode | 'count'; qty: number }) =>
      mode === 'count' ? api.countStock({ menu_item_id: item.menu_item_id, actual: qty }) : api.setStock({ menu_item_id: item.menu_item_id, qty, mode }),
    onSuccess: () => setEditing(null),
    onSettled: refresh,
  });
  const openStock = (item: StockItem) => {
    stockChange.reset();
    setNumber('');
    setEditing(item);
  };

  const unsupported = isApiError(stock.error) && stock.error.status === 404;
  const typed = parseCount(number, 0, MAX_PIECES);
  const title = own ? `${t('sales.title')} · ${stations.nameOf(own)}` : t('sales.title');

  return (
    <Screen
      title={title}
      subtitle={stock.data ? `${saved.staff?.name ?? ''} · ${stock.data.day}` : saved.staff?.name}
      onBack={() => router.back()}
      toolbar={
        own ? undefined : (
          <ChipRow>
            <Chip label={t('station.all')} selected={station === 'all'} onPress={() => setPicked('all')} />
            {stations.list.map((s) => (
              <Chip key={s.id} label={stations.label(s)} selected={station === s.id} onPress={() => setPicked(s.id)} />
            ))}
          </ChipRow>
        )
      }
    >
      {unsupported ? <Banner tone="warning" message={t('sales.unsupported')} /> : null}
      {stock.error && !unsupported ? <Banner tone="danger" message={messageOf(stock.error, t)} /> : null}
      {stock.data ? <StockSummary totals={stock.data.totals} /> : null}
      {stock.data ? (
        <Box gap="sm">
          <SectionTitle title={t('sales.dishes')} />
          <Text variant="footnote" tone="muted">
            {t('sales.hint')}
          </Text>
          {stock.data.items.map((item) => (
            <StockRow key={item.menu_item_id} item={item} onPress={() => openStock(item)} />
          ))}
        </Box>
      ) : null}

      <Sheet visible={editing !== null} title={editing?.name_uz ?? ''} onClose={() => setEditing(null)}>
        {stockChange.error ? <Banner tone="danger" message={messageOf(stockChange.error, t)} /> : null}
        <Input
          large
          accessibilityLabel={t('sales.number')}
          placeholder={t('sales.number')}
          keyboardType="number-pad"
          value={number}
          onChangeText={setNumber}
          invalid={number !== '' && typed === null}
        />
        <Button
          title={t('sales.setNow')}
          block
          disabled={typed === null || stockChange.isPending}
          loading={stockChange.isPending && stockChange.variables?.mode === 'set'}
          onPress={() => editing && typed !== null && stockChange.mutate({ item: editing, mode: 'set', qty: typed })}
        />
        <Button
          title={t('sales.add')}
          icon="add"
          variant="secondary"
          block
          disabled={typed === null || typed < 1 || stockChange.isPending}
          loading={stockChange.isPending && stockChange.variables?.mode === 'add'}
          onPress={() => editing && typed !== null && stockChange.mutate({ item: editing, mode: 'add', qty: typed })}
        />
        {editing?.tracked ? (
          <Row gap="sm">
            <Box flex>
              <Button
                title={t('sales.count')}
                variant="tinted"
                block
                disabled={typed === null || stockChange.isPending}
                loading={stockChange.isPending && stockChange.variables?.mode === 'count'}
                onPress={() => typed !== null && stockChange.mutate({ item: editing, mode: 'count', qty: typed })}
              />
            </Box>
            <Box flex>
              <Button
                title={t('sales.clear')}
                variant="ghost"
                block
                disabled={stockChange.isPending}
                loading={stockChange.isPending && stockChange.variables?.mode === 'clear'}
                onPress={() => stockChange.mutate({ item: editing, mode: 'clear', qty: 0 })}
              />
            </Box>
          </Row>
        ) : null}
      </Sheet>
    </Screen>
  );
}

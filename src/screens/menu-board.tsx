import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { AppState, useWindowDimensions } from 'react-native';

import { Chip } from '@/components/atoms/controls';
import { DishCard, DishGrid, MenuDeviceSheet, MenuRail } from '@/components/domain/menu-board';
import { Banner } from '@/components/molecules/banner';
import { ChipRow, EmptyState } from '@/components/molecules/basics';
import { Row } from '@/components/primitives/box';
import { Screen } from '@/components/templates/screen';
import { keys } from '@/data/api';
import type { MenuItem } from '@/data/contract';
import { boardCategories, boardLayout, dealColumns } from '@/data/menu';
import { photoSource } from '@/data/menu-photo';
import { useSession } from '@/data/session';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';
import { sizes } from '@/theme';

/** A menu device cannot read the change feed: the menu (prices, stop-list, photos) is asked again this often. */
const MENU_REFRESH_MS = 30_000;

/**
 * A menu device's only screen (kassa 0.1.17, paired with `kind: "menu"`, no login): the menu by category — photo, name,
 * prices — read-only, in large type: a waiter hands it to guests like a paper menu. UZ / RU on top for the guest;
 * holding the restaurant's name opens the device sheet (unpair) — nothing a guest finds by tapping. Refreshes by itself,
 * on return to the app and on pull-down. A tablet: dishes in 2–4 columns in the kitchen's sizes, the categories in a
 * side rail when it is on its side (chips on top when upright); a phone: chips on top, one column.
 */
export default function MenuBoardScreen() {
  const { t, nameOf, locale, setLocale } = useT();
  const { api, saved } = useSession();
  const [device, setDevice] = useState(false);
  const layout = boardLayout(useWindowDimensions().width, sizes['menu-rail'], sizes['dish-card']);
  const wide = layout.columns > 1;
  const menu = useQuery({ queryKey: keys.menu, queryFn: api.menu, refetchInterval: MENU_REFRESH_MS });
  const { refetch } = menu;
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => state === 'active' && void refetch());
    return () => sub.remove();
  }, [refetch]);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = () => {
    setRefreshing(true);
    void refetch().finally(() => setRefreshing(false));
  };

  const categories = useMemo(() => boardCategories(menu.data?.categories ?? []), [menu.data]);
  const [picked, setPicked] = useState<string | null>(null);
  // A category that empties out (all its dishes switched off) falls back to the first one.
  const current = categories.find((c) => c.id === picked) ?? categories[0];

  const card = (item: MenuItem) => (
    <DishCard key={`${item.id}|${item.image ?? ''}`} item={item} photo={photoSource(item, saved)} large={wide} />
  );
  const notes = (
    <>
      {menu.error ? <Banner tone="danger" message={messageOf(menu.error, t)} large={wide} /> : null}
      {menu.data && categories.length === 0 ? <EmptyState icon="receipt" message={t('menuBoard.empty')} /> : null}
    </>
  );

  return (
    <Screen
      title={saved.restaurant ?? t('menuBoard.title')}
      large
      onTitleLongPress={() => setDevice(true)}
      actions={
        <>
          <Chip label="UZ" selected={locale === 'uz'} onPress={() => setLocale('uz')} />
          <Chip label="RU" selected={locale === 'ru'} onPress={() => setLocale('ru')} />
        </>
      }
      toolbar={
        !layout.rail && categories.length > 1 ? (
          <ChipRow>
            {categories.map((c) => (
              <Chip key={c.id} large label={nameOf(c)} selected={c.id === current?.id} onPress={() => setPicked(c.id)} />
            ))}
          </ChipRow>
        ) : undefined
      }
      scroll={!wide}
      onRefresh={wide ? undefined : refresh}
      refreshing={refreshing}
    >
      {wide ? (
        <Row flex gap="none" align="stretch">
          {layout.rail && categories.length > 1 ? <MenuRail categories={categories} current={current?.id} onPick={setPicked} /> : null}
          <DishGrid columns={dealColumns(current?.items ?? [], layout.columns)} top={notes} refreshing={refreshing} onRefresh={refresh}>
            {card}
          </DishGrid>
        </Row>
      ) : (
        <>
          {notes}
          {current?.items.map(card)}
        </>
      )}
      <MenuDeviceSheet visible={device} onClose={() => setDevice(false)} />
    </Screen>
  );
}

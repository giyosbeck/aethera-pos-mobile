import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';

import { Button } from '@/components/atoms/button';
import { Chip, Fab, Stepper } from '@/components/atoms/controls';
import { Input } from '@/components/atoms/input';
import { playSuccess } from '@/components/atoms/pressable';
import { VoiceOrderSheet } from '@/components/domain/voice-order';
import { CartBar, MenuItemRow } from '@/components/domain/waiter';
import { Banner } from '@/components/molecules/banner';
import { ChipRow, EmptyState } from '@/components/molecules/basics';
import { ItemList } from '@/components/molecules/item-list';
import { Sheet } from '@/components/molecules/sheet';
import { Box, Row, Stack } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import { keys } from '@/data/api';
import { bronAddTo, bronCartKey, bronFromParams, isLaterDay, orderableLater, shortDay, toReservationRequest } from '@/data/bron';
import { cartCount, cartTotal, toRequest, type CartLine } from '@/data/cart';
import { useCart } from '@/data/cart-store';
import { isNetworkError } from '@/data/http';
import type { MenuItem } from '@/data/contract';
import { filterMenu, isMenuEmpty, soldOutLast } from '@/data/menu';
import { menuPhotos } from '@/data/menu-photo';
import { useSession } from '@/data/session';
import { speechEngine } from '@/data/voice/engine';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';
import { usePlain } from '@/theme/plain';

/**
 * The menu for one order: category chips + search, a sheet per dish (portion, quantity), the big mic, the cart, send. A dish
 * shows its photo when the kassa has one; the list mounts only the rows near the screen, so photos load as it scrolls.
 * Bron mode (kassa 0.1.14, `id` = «bron» + the header in the params): the same picking, then «Bronni tasdiqlash» posts
 * the header and the dishes in one call; nothing goes to a kitchen until «Keldi». With `addTo` (a booked bron's id) the
 * dishes picked join that bron instead (one call, at least one dish; the cart is the bron's, whatever its header).
 */
export default function MenuScreen() {
  const params = useLocalSearchParams<{ id: string }>();
  const { id } = params;
  const bron = bronFromParams(params);
  const addTo = bronAddTo(params);
  const { t, sum, nameOf } = useT();
  const plain = usePlain();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { api, saved } = useSession();
  const { cart, add, setQty, clear } = useCart(addTo ? `bron-add|${addTo}` : bron ? bronCartKey(bron) : id);
  const [category, setCategory] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<MenuItem | null>(null);
  const [portionId, setPortionId] = useState('');
  const [qty, setQtyState] = useState(1);
  const [cartOpen, setCartOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  // An app or a phone without the engine cannot listen: no mic there at all.
  const [canListen] = useState(() => speechEngine() !== null);

  const menu = useQuery({ queryKey: keys.menu, queryFn: api.menu, staleTime: 60_000 });
  // Bron for a later day: today's stop-list does not apply (the kassa takes it and re-checks at «Keldi»). The kassa's
  // today, not the phone clock; until it is known the stop-list holds.
  const kassaToday = useQuery({ queryKey: keys.reservations('today'), queryFn: () => api.reservations(), enabled: bron !== null });
  const later = bron !== null && isLaterDay(bron.day, kassaToday.data?.day);
  const sorted = useMemo(() => (menu.data?.categories ?? []).slice().sort((a, b) => a.sort - b.sort), [menu.data]);
  const laterCategories = useMemo(() => sorted.map((c) => ({ ...c, items: c.items.map(orderableLater) })), [sorted]);
  const categories = later ? laterCategories : sorted;
  const items = useMemo(() => soldOutLast(filterMenu(categories, category, query)), [categories, category, query]);
  const photoOf = useMemo(() => menuPhotos(menu.data, saved), [menu.data, saved]);
  const allItems = useMemo(() => categories.flatMap((c) => c.items), [categories]);

  const send = useMutation({
    // The ref is read from the cart as it is now: a retry of the same cart reuses it, so the kitchen never gets it twice.
    mutationFn: () => api.addItems(id, toRequest(cart)),
    onSuccess: (order) => {
      playSuccess();
      clear();
      setCartOpen(false);
      queryClient.setQueryData(keys.order(id), order);
      void queryClient.invalidateQueries({ queryKey: keys.myOrders });
      router.back();
    },
  });
  // Bron: one call, header + dishes (none is fine); a retry of the same cart is the same bron.
  const book = useMutation({
    mutationFn: () => api.reserve(toReservationRequest(bron!, cart)),
    onSuccess: () => {
      playSuccess();
      clear();
      setCartOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['reservations'] });
      void queryClient.invalidateQueries({ queryKey: keys.tables });
      router.back();
    },
  });
  // More dishes on a booked bron: one call; a retry of the same cart adds nothing twice.
  const addToBron = useMutation({
    mutationFn: () => api.addReservationItems(addTo!, toRequest(cart)),
    onSuccess: () => {
      playSuccess();
      clear();
      setCartOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['reservations'] });
      router.back();
    },
  });
  const submit = addTo ? addToBron : bron ? book : send;

  const pick = (item: MenuItem) => {
    setPicked(item);
    setPortionId(item.portions[0]?.id ?? '');
    setQtyState(1);
  };

  const portion = picked?.portions.find((p) => p.id === portionId);
  const addPicked = () => {
    if (!picked || !portion) return;
    add({ menuItemId: picked.id, portionId: portion.id, nameUz: picked.name_uz, nameRu: picked.name_ru, label: portion.label, price: portion.price, qty, comment: '' });
    setPicked(null);
  };

  /** Voice order confirmed: its lines join the cart, and the cart opens for the usual «Oshxonaga yuborish». */
  const addVoice = (lines: Omit<CartLine, 'key'>[]) => {
    lines.forEach(add);
    setVoiceOpen(false);
    if (lines.length > 0) setCartOpen(true);
  };

  const count = cartCount(cart);
  // A menu not entered yet has nothing a voice order could find.
  const mic = canListen && menu.data !== undefined && !isMenuEmpty(menu.data);
  return (
    <Screen
      title={
        bron
          ? t(addTo ? 'bron.addTitle' : 'bron.menuTitle', {
              table: bron.tableName,
              zone: bron.zoneName ? ` (${bron.zoneName})` : '',
              day: shortDay(bron.day),
              time: bron.time,
            })
          : t('menu.title')
      }
      onBack={() => router.back()}
      scroll={false}
      floating={mic ? <Fab icon="mic" label={t('voice.title')} onPress={() => setVoiceOpen(true)} /> : null}
      toolbar={
        <Stack gap="none">
          <Box px="lg">
            <Input accessibilityLabel={t('menu.search')} placeholder={t('menu.search')} value={query} onChangeText={setQuery} autoCorrect={false} />
          </Box>
          <ChipRow>
            <Chip label={t('menu.all')} selected={category === null} onPress={() => setCategory(null)} />
            {categories.map((c) => (
              <Chip key={c.id} label={nameOf(c)} selected={category === c.id} onPress={() => setCategory(c.id)} />
            ))}
          </ChipRow>
        </Stack>
      }
      footer={
        addTo ? (
          count > 0 ? <Button title={t('bron.addBar', { n: count })} icon="calendar" size="lg" onPress={() => setCartOpen(true)} block /> : undefined
        ) : bron ? (
          <Button title={t('bron.confirmBar', { n: count })} icon="calendar" size="lg" onPress={() => setCartOpen(true)} block />
        ) : count > 0 ? (
          <CartBar count={count} total={cartTotal(cart)} onPress={() => setCartOpen(true)} />
        ) : undefined
      }
    >
      <ItemList
        items={items}
        keyOf={(item) => item.id}
        underFab={mic}
        top={
          menu.error ? (
            <Banner tone="danger" message={messageOf(menu.error, t)} />
          ) : plain && menu.isPending ? (
            <Text variant="body" tone="muted">
              {t('common.loading')}
            </Text>
          ) : menu.data && items.length === 0 ? (
            <EmptyState icon="search" message={plain && query.trim() === '' ? t('menu.empty') : t('menu.nothing', { q: query })} />
          ) : null
        }
      >
        {(item) => <MenuItemRow item={item} photo={photoOf(item.id)} onPress={() => pick(item)} />}
      </ItemList>

      <Sheet
        visible={picked !== null}
        title={picked ? nameOf(picked) : ''}
        onClose={() => setPicked(null)}
        footer={<Button title={t('menu.add', { sum: sum((portion?.price ?? 0) * qty) })} icon="cart" onPress={addPicked} block />}
      >
        {picked && picked.portions.length > 1 ? (
          <Stack gap="sm">
            <Text variant="section" tone="muted">
              {t('menu.portion')}
            </Text>
            <Row wrap gap="sm">
              {picked.portions.map((p) => (
                <Chip key={p.id} wrap label={`${p.label} · ${sum(p.price)}`} selected={p.id === portionId} onPress={() => setPortionId(p.id)} />
              ))}
            </Row>
          </Stack>
        ) : null}
        <Text variant="section" tone="muted">
          {t('menu.qty')}
        </Text>
        <Stepper value={qty} onChange={setQtyState} label={t('menu.qty')} />
      </Sheet>

      <VoiceOrderSheet visible={voiceOpen} items={allItems} photoOf={photoOf} onClose={() => setVoiceOpen(false)} onAdd={addVoice} />

      <Sheet
        visible={cartOpen}
        title={t('cart.title')}
        onClose={() => setCartOpen(false)}
        footer={
          <Button
            title={
              addTo
                ? t('bron.addConfirm', { sum: sum(cartTotal(cart)) })
                : bron
                  ? count > 0
                    ? t('bron.confirm', { sum: sum(cartTotal(cart)) })
                    : t('bron.book')
                  : t('cart.send', { sum: sum(cartTotal(cart)) })
            }
            icon={bron ? 'calendar' : plain ? 'check' : 'send'}
            size="lg"
            disabled={count === 0 && (!bron || addTo !== null)}
            loading={submit.isPending}
            onPress={() => submit.mutate()}
            block
          />
        }
      >
        {submit.error ? (
          <Banner tone="danger" message={plain && !bron && isNetworkError(submit.error) ? t('cart.notSaved') : messageOf(submit.error, t)} />
        ) : null}
        {plain && !bron && !submit.error ? (
          <Text variant="body" tone="muted">
            {t('cart.keepNote')}
          </Text>
        ) : null}
        {bron && !addTo && count === 0 ? (
          <Text variant="callout" tone="muted">
            {t('bron.noDishes')}
          </Text>
        ) : null}
        {cart.lines.map((line) => (
          <Stack key={line.key} gap="xs">
            <Text variant="headline">{nameOf({ name_uz: line.nameUz, name_ru: line.nameRu })}</Text>
            <Text variant="footnote" tone="muted">
              {line.label} · {sum(line.price * line.qty)}
              {line.comment ? ` · ${line.comment}` : ''}
            </Text>
            <Stepper value={line.qty} min={0} onChange={(n) => setQty(line.key, n)} label={t('menu.qty')} />
          </Stack>
        ))}
      </Sheet>
    </Screen>
  );
}

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, renderHook, waitFor } from '@testing-library/react-native';

import { useCart, useUnsentCart } from '@/data/cart-store';
import { NetworkError } from '@/data/http';

import { EndedCarts } from './ended-carts';

/**
 * Dishes picked for a bill that somebody else has ended (a manager freed the table, the 05:00 clean-up, the kassa): they
 * can never be sent, nobody opens that order again, and they kept «Yangilash majburiy» away until the app restarted.
 */
const mock = { pagesOverHome: false, order: jest.fn() };
const mockSaved = { staff: { id: 'w1', name: 'Sardor', role: 'waiter' } as object | null };
jest.mock('expo-router', () => ({ useRouter: () => ({ canDismiss: () => mock.pagesOverHome }), useSegments: () => ['waiter'] }));
jest.mock('@/data/session', () => ({ useSession: () => ({ saved: mockSaved, api: { order: (id: string) => mock.order(id) } }) }));

const LINE = { menuItemId: 'm', portionId: 'p', nameUz: 'Osh', nameRu: 'Плов', label: '1', price: 40000, qty: 1, comment: '' };
const pickFor = async (key: string) => {
  const { result } = await renderHook(() => ({ ...useCart(key), unsent: useUnsentCart() }));
  await act(async () => result.current.add(LINE));
  return result;
};
const home = async () => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } });
  const page = () => (
    <QueryClientProvider client={client}>
      <EndedCarts />
    </QueryClientProvider>
  );
  const view = await render(page());
  return { client, again: () => view.rerender(page()) };
};
/** Time for an answer to arrive and be used, where the test expects that nothing happens. */
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 50)));

const keys = ['o1', 'bron|t1|2026-12-26|18:00|2|', 'bron-add|r1'];
beforeEach(() => {
  mock.pagesOverHome = false;
  mock.order = jest.fn(async (id: string) => ({ id, status: 'open' }));
});
afterEach(async () => {
  for (const key of keys) {
    const { result } = await renderHook(() => useCart(key));
    await act(async () => result.current.clear());
  }
});

it.each(['void', 'closed'])('drops the dishes of a bill that is «%s» by now', async (status) => {
  mock.order = jest.fn(async (id: string) => ({ id, status }));
  const cart = await pickFor('o1');
  expect(cart.current.unsent).toBe(true);
  await home();
  await waitFor(() => expect(cart.current.unsent).toBe(false));
  expect(mock.order).toHaveBeenCalledWith('o1');
});

it('notices it from the live feed, long after the waiter went back to the tables', async () => {
  const cart = await pickFor('o1');
  const { client } = await home();
  await settle();
  expect(cart.current.unsent).toBe(true);
  mock.order = jest.fn(async (id: string) => ({ id, status: 'void' }));
  await act(async () => client.invalidateQueries({ queryKey: ['order'] }));
  await waitFor(() => expect(cart.current.unsent).toBe(false));
});

it('keeps them while the bill is open, and while nobody can say', async () => {
  const cart = await pickFor('o1');
  await home();
  await settle();
  expect(cart.current.cart.lines).toHaveLength(1);
  mock.order = jest.fn(async () => {
    throw new NetworkError('x');
  });
  await home();
  await settle();
  expect(mock.order).toHaveBeenCalled();
  expect(cart.current.cart.lines).toHaveLength(1);
});

it('never takes them from under his finger: an open menu or order page is left first', async () => {
  mock.pagesOverHome = true;
  mock.order = jest.fn(async (id: string) => ({ id, status: 'void' }));
  const cart = await pickFor('o1');
  const { again } = await home();
  await settle();
  expect(cart.current.cart.lines).toHaveLength(1);
  mock.pagesOverHome = false;
  await again();
  await waitFor(() => expect(cart.current.unsent).toBe(false));
});

it('asks about bills only: a bron being picked is not one', async () => {
  const booked = await pickFor(keys[1]!);
  await pickFor(keys[2]!);
  await home();
  await settle();
  expect(mock.order).not.toHaveBeenCalled();
  expect(booked.current.cart.lines).toHaveLength(1);
});

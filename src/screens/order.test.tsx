import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, renderHook, waitFor } from '@testing-library/react-native';
import type { EffectCallback } from 'react';

import { useCart, useUnsentCart } from '@/data/cart-store';
import { NetworkError } from '@/data/http';
import { I18nProvider, translate } from '@/i18n';
import { uz } from '@/i18n/dictionary';

import OrderScreen from './order';

/**
 * «Stol boʻshadi» (2026-12-26): Sinov has no kassa screen, so the waiter ends the bill on his phone. Namuna's
 * kassa never announces `free_table`: its order page must stay exactly as it was.
 */
const DISH = {
  menu_item_id: 'm', portion_id: 'p', name_uz: 'Osh', name_ru: 'Плов', label: '1', qty: 1, price: 40000, comment: '', station: 'oshxona',
  sent_at: '', started_at: null, ready_at: null, served_at: null, void_reason: null,
};
const ORDER = {
  id: 'o1', table_id: 't', table_name: 'Stol 53', waiter_id: 'w1', waiter_name: 'Sardor', status: 'open', guests: 2, opened_at: '',
  closed_at: null, subtotal: 80000, discount: 0, service_pct: 0, service: 0, total: 80000,
  items: [{ ...DISH, id: 'i1', status: 'served' }, { ...DISH, id: 'i2', status: 'new' }],
};
const mockServer = { freeTable: true as boolean | undefined, order: ORDER as object, free: jest.fn() };
const mockSaved = { staff: { id: 'w1', name: 'Sardor', role: 'waiter' }, server: { host: 'h', port: 1 }, remote: null as object | null };
const mockBack = jest.fn();
const mockDismissTo = jest.fn();
/** Another page was opened over this one (a tapped notification): it stays mounted, without the focus. */
const mockFocus = { lose: () => undefined as void };
const mockApi = {
  health: async () => ({ ok: true, version: '0.1.20', restaurant: 'R', server_time: '', ...(mockServer.freeTable ? { free_table: true } : {}) }),
  order: async () => mockServer.order,
  menu: async () => ({ version: 1, categories: [] }),
  freeTable: (id: string) => mockServer.free(id),
};
jest.mock('@/data/session', () => ({ useSession: () => ({ api: mockApi, saved: mockSaved }) }));
jest.mock('@/data/live', () => ({ useLive: () => ({ online: true }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: mockBack, dismissTo: mockDismissTo }),
  useLocalSearchParams: () => ({ id: 'o1' }),
  useFocusEffect: (effect: EffectCallback) =>
    jest.requireActual<typeof import('react')>('react').useEffect(() => {
      const leave = effect();
      mockFocus.lose = () => leave?.();
      return leave;
    }, [effect]),
}));

const open = async () => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  const screen = await render(
    <QueryClientProvider client={client}>
      <I18nProvider>
        <OrderScreen />
      </I18nProvider>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(screen.getByText('Stol 53')).toBeTruthy());
  // The kassa has said its version: every button that will come is on screen.
  const { status, items } = mockServer.order as typeof ORDER;
  if (status === 'open' && items.some((i) => i.status === 'new')) await waitFor(() => expect(screen.getByText(uz['order.served'])).toBeTruthy());
  return screen;
};

beforeEach(() => {
  mockServer.freeTable = true;
  mockServer.order = ORDER;
  mockServer.free = jest.fn(async () => ({ ...ORDER, status: 'void' }));
  mockSaved.staff = { id: 'w1', name: 'Sardor', role: 'waiter' };
  mockSaved.remote = null;
  mockBack.mockClear();
  mockDismissTo.mockClear();
});

it('asks once, says which dishes were not marked, frees the table and goes back to the tables', async () => {
  const screen = await open();
  await fireEvent.press(screen.getByText(uz['order.free']));
  expect(mockServer.free).not.toHaveBeenCalled();
  expect(screen.getByText('Stol 53 boʻshadimi?')).toBeTruthy();
  expect(screen.getByText(translate('uz', 'order.freeUnserved', { n: 1 }))).toBeTruthy();
  await fireEvent.press(screen.getByText(uz['order.freeYes']));
  await waitFor(() => expect(mockDismissTo).toHaveBeenCalledTimes(1));
  // Never one page back: opened from a camera message, that is another table's page, and it looks the same.
  expect(mockDismissTo).toHaveBeenCalledWith('/waiter');
  expect(mockBack).not.toHaveBeenCalled();
  expect(mockServer.free).toHaveBeenCalledWith('o1');
});

it('says nothing about dishes when each was taken to the table or cancelled', async () => {
  mockServer.order = { ...ORDER, items: [{ ...DISH, id: 'i1', status: 'served' }, { ...DISH, id: 'i2', status: 'void' }] };
  const screen = await open();
  await waitFor(() => expect(screen.getByText(uz['order.free'])).toBeTruthy());
  await fireEvent.press(screen.getByText(uz['order.free']));
  expect(screen.getByText(uz['order.freeHint'])).toBeTruthy();
  expect(screen.queryByText(/Olib bordim» bosilmagan/)).toBeNull();
});

it('keeps the question open when the network drops, so he presses again', async () => {
  mockServer.free = jest.fn().mockRejectedValueOnce(new NetworkError('timeout')).mockResolvedValue({ ...ORDER, status: 'void' });
  const screen = await open();
  await fireEvent.press(screen.getByText(uz['order.free']));
  await fireEvent.press(screen.getByText(uz['order.freeYes']));
  await waitFor(() => expect(screen.getByText(uz['error.network'])).toBeTruthy());
  expect(mockDismissTo).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText(uz['order.freeYes']));
  await waitFor(() => expect(mockDismissTo).toHaveBeenCalledTimes(1));
});

it.each([
  ['a restaurant whose kassa closes the bills', () => (mockServer.freeTable = undefined)],
  ['another waiter', () => (mockSaved.staff = { id: 'w2', name: 'Malika', role: 'waiter' })],
])('has no button for %s', async (_who, set) => {
  set();
  const screen = await open();
  expect(screen.queryByText(uz['order.free'])).toBeNull();
});

it.each(['manager', 'admin'])('has the button for a %s on anyone’s table', async (role) => {
  mockSaved.staff = { id: 'x', name: 'Boss', role };
  const screen = await open();
  await waitFor(() => expect(screen.getByText(uz['order.free'])).toBeTruthy());
});

it('a table freed meanwhile says so, with nothing left to press', async () => {
  mockServer.order = { ...ORDER, status: 'void' };
  const screen = await open();
  await waitFor(() => expect(screen.getByText(uz['order.freed'])).toBeTruthy());
  for (const key of ['order.free', 'order.served', 'order.addDishes'] as const) expect(screen.queryByText(uz[key])).toBeNull();
});

/** The kassa answers when the test says so. */
const lateFree = () => {
  let answer: (order: object) => void = () => undefined;
  mockServer.free = jest.fn(() => new Promise((resolve) => (answer = resolve)));
  return () => act(async () => answer({ ...ORDER, status: 'void' }));
};

describe('dishes picked and not sent', () => {
  const LINE = { menuItemId: 'm', portionId: 'p', nameUz: 'Osh', nameRu: 'Плов', label: '1', price: 40000, qty: 3, comment: '' };
  const pick = async () => {
    const { result } = await renderHook(() => ({ ...useCart('o1'), unsent: useUnsentCart() }));
    await act(async () => result.current.add(LINE));
    return result;
  };
  afterEach(async () => {
    const { result } = await renderHook(() => useCart('o1'));
    await act(async () => result.current.clear());
  });

  it('are named in the question, and go with the table: nothing unsent holds back «Yangilash majburiy» afterwards', async () => {
    const cart = await pick();
    expect(cart.current.unsent).toBe(true);
    const screen = await open();
    await fireEvent.press(screen.getByText(uz['order.free']));
    expect(screen.getByText(translate('uz', 'order.freeUnsent', { n: 3 }))).toBeTruthy();
    await fireEvent.press(screen.getByText(uz['order.freeYes']));
    await waitFor(() => expect(mockDismissTo).toHaveBeenCalledTimes(1));
    expect(cart.current.cart.lines).toHaveLength(0);
    expect(cart.current.unsent).toBe(false);
  });

  it('stay in the cart when the table was not freed', async () => {
    mockServer.free = jest.fn().mockRejectedValue(new NetworkError('timeout'));
    const cart = await pick();
    const screen = await open();
    await fireEvent.press(screen.getByText(uz['order.free']));
    await fireEvent.press(screen.getByText(uz['order.freeYes']));
    await waitFor(() => expect(screen.getByText(uz['error.network'])).toBeTruthy());
    expect(cart.current.cart.lines).toHaveLength(1);
  });

  it('are not mentioned when there are none', async () => {
    const screen = await open();
    await fireEvent.press(screen.getByText(uz['order.free']));
    expect(screen.queryByText(/Savatda/)).toBeNull();
  });
});

describe('an answer that comes late', () => {
  it('does not close the page the waiter has opened over this one meanwhile', async () => {
    const answer = lateFree();
    const screen = await open();
    await fireEvent.press(screen.getByText(uz['order.free']));
    await fireEvent.press(screen.getByText(uz['order.freeYes']));
    mockFocus.lose();
    await answer();
    // Back on this page he reads what happened.
    await waitFor(() => expect(screen.getByText(uz['order.freed'])).toBeTruthy());
    expect(mockDismissTo).not.toHaveBeenCalled();
  });

  it('does not close another page after he left this one', async () => {
    const answer = lateFree();
    const screen = await open();
    await fireEvent.press(screen.getByText(uz['order.free']));
    await fireEvent.press(screen.getByText(uz['order.freeYes']));
    await screen.unmount();
    await answer();
    expect(mockDismissTo).not.toHaveBeenCalled();
  });

  it('holds the question open: it cannot be closed while the kassa is being asked', async () => {
    const answer = lateFree();
    const screen = await open();
    await fireEvent.press(screen.getByText(uz['order.free']));
    expect(screen.getByLabelText('close')).toBeTruthy();
    await fireEvent.press(screen.getByText(uz['order.freeYes']));
    await waitFor(() => expect(screen.queryByLabelText('close')).toBeNull());
    await answer();
    await waitFor(() => expect(mockDismissTo).toHaveBeenCalledTimes(1));
  });
});

it('has no button for an owner who came through the internet: the relay does not pass it on (403 remote_refused)', async () => {
  mockSaved.staff = { id: 'x', name: 'Boss', role: 'admin' };
  mockSaved.remote = { restaurantId: 'r1' };
  const screen = await open();
  expect(screen.getByText(uz['order.served'])).toBeTruthy();
  expect(screen.queryByText(uz['order.free'])).toBeNull();
});

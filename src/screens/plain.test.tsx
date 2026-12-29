import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';
import type { EffectCallback, ReactElement } from 'react';
import { BackHandler } from 'react-native';

import { PlainMode } from '@/components/templates/plain-mode';
import { ApiError, NetworkError } from '@/data/http';
import { I18nProvider, translate } from '@/i18n';
import { uz, type Key } from '@/i18n/dictionary';
import { PLAIN_MAX_FONT_SCALE, PlainProvider, usePlain } from '@/theme/plain';
import { Text } from '@/components/primitives/text';

import ControlScreen from './control';
import LoginScreen from './login';
import MenuScreen from './menu';
import ModeScreen from './mode';
import OrderScreen from './order';
import SettingsScreen from './settings';
import SignInScreen from './sign-in';
import SignalScreen from './signal';
import StaffScreen from './staff';
import WaiterHomeScreen from './waiter-home';

/**
 * Plain mode on the real screens (owner 2026-12-25: «programmani uncha tushunmaydi, ofitsiantlar ishlatadi»), and the
 * same screens for a restaurant without it (Namuna), which must stay as they were.
 */
const TABLES_ONLY = ['purchases', 'batches', 'pairing', 'calls', 'ratings', 'kitchen', 'stoplist', 'sales', 'bron', 'report', 'bills', 'cashier'];
const plainText = (key: Key, params: Record<string, string | number> = {}) => translate('uz', key, params, true);

const NOW = Date.now();
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const DISH = { id: 'm', name_uz: 'Osh', name_ru: 'Плов', station: 'osh', target_min: 10, active: true, stopped: false, portions: [{ id: 'p', label: '1', price: 40000 }, { id: 'p2', label: '0,7', price: 30000 }] };
const ITEM = {
  menu_item_id: 'm', portion_id: 'p', name_uz: 'Osh', name_ru: 'Плов', label: '1', qty: 1, price: 40000, comment: '', station: 'osh',
  sent_at: '', started_at: null, ready_at: null, served_at: null, void_reason: null,
};
const ORDER = {
  id: 'o1', table_id: 't2', table_name: 'Stol 6', waiter_id: 'w1', waiter_name: 'Sardor', status: 'open', guests: 2, opened_at: '',
  closed_at: null, subtotal: 40000, discount: 0, service_pct: 0, service: 0, total: 40000, items: [{ ...ITEM, id: 'i1', status: 'new' }],
};
const ALERT = {
  id: 'a1', at: ago(3), kind: 'table_unattended', level: 'alarm', title: 'Stol 5: ofitsiant kelmadi', text: '21:33 dan beri, 6:48 — GIF isbot',
  camera: 'nvr1-ch17', zone: 'Zal', table: 'Stol 5', clip_url: 'http://cam/klip/2026-12-26/stol5-oxirgi.gif', acked_at: null, acked_by: null,
};
type Busy = { id: string; total: number; waiter_id: string; waiter_name: string; opened_at: string };
const MINE: Busy = { id: 'o1', total: 40000, waiter_id: 'w1', waiter_name: 'Sardor', opened_at: ago(30) };
const mock = {
  off: undefined as string[] | undefined,
  down: false,
  freeTable: true,
  busy: null as Busy | null,
  /** My bill at «Stol 6»; null: that table is free. */
  own: null as Busy | null,
  alerts: [] as object[],
  addStaff: jest.fn(),
  addItems: jest.fn(),
  params: {} as Record<string, string>,
  found: null as object | null,
  /** `null`: the kassa refuses the menu (an error), not «no dishes». */
  dishes: [] as object[] | null,
  order: {} as object,
  mine: [] as object[],
};
const mockSaved = {
  staff: { id: 'w1', name: 'Sardor', role: 'waiter' }, mode: 'waiter' as string | null, server: { host: 'h', port: 1 }, lastServer: { host: 'h', port: 1 },
  restaurant: 'Sinov', deviceToken: 'd', demo: false, remote: null, menu: false,
};
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn(), canDismiss: () => false, canGoBack: () => true };
const mockSession = { setMode: jest.fn(), logout: jest.fn(), forgetServer: jest.fn(), login: jest.fn(), phoneLogin: jest.fn(), startDemo: jest.fn(), goHome: jest.fn() };
const mockApi: Record<string, unknown> = {
  health: async () => {
    if (mock.down) throw Object.assign(new Error('x'), { status: 0 });
    return { ok: true, version: '0.1.20', restaurant: 'R', server_time: '', role_ladder: 2, staff_delete: true, ...(mock.freeTable ? { free_table: true } : {}), ...(mock.off ? { features_off: mock.off } : {}) };
  },
  tables: async () => {
    if (mock.down) throw new NetworkError('x');
    return {
      zones: [
        {
          id: 'z', name: 'Zal', sort: 1,
          tables: [
            { id: 't1', name: 'Stol 5', seats: 4, open_order: mock.busy, reservation: null },
            { id: 't2', name: 'Stol 6', seats: 4, open_order: mock.own, reservation: null },
          ],
        },
      ],
    };
  },
  myOrders: async () => ({ orders: mock.mine }),
  openCalls: async () => ({ calls: [] }),
  order: async () => mock.order,
  addItems: (id: string, body: object) => mock.addItems(id, body),
  openOrder: jest.fn(async () => ({ ...ORDER, id: 'new' })),
  freeTable: jest.fn(async () => {
    mock.own = null;
    return { ...ORDER, status: 'void' };
  }),
  stations: async () => ({ stations: [] }),
  menu: async () => {
    if (mock.dishes === null) throw new NetworkError('x');
    return { version: 1, categories: [{ id: 'c', name_uz: 'Taomlar', name_ru: 'Блюда', sort: 1, items: mock.dishes }] };
  },
  staff: async () => ({ staff: [{ id: 'c', name: 'Olim', role: 'waiter', station: null, active: true, telegram: true }] }),
  deletedStaff: async () => ({ staff: [] }),
  addStaff: (body: object) => mock.addStaff(body),
  alerts: async () => {
    if (mock.down) throw new NetworkError('x');
    return { alerts: mock.alerts, reports: [], unacked: 1 };
  },
  loginStaff: async () => ({ telegram: true, staff: [{ id: 'x', name: 'Olim', telegram: true }] }),
};
jest.mock('@/data/session', () => ({ useSession: () => ({ api: mockApi, saved: mockSaved, ...mockSession }) }));
jest.mock('@/data/support', () => ({ useSupported: (_what: string, enabled = true) => enabled, useSupportState: () => 'yes' }));
jest.mock('@/data/updates', () => ({ useUpdateInfo: () => ({ runtime: '1.0.5', channel: 'c', label: 'l', pending: false, apply: jest.fn() }) }));
jest.mock('@/data/live', () => ({ useLive: () => ({ online: true }), useSubscribe: () => undefined, useLiveEvent: () => undefined }));
jest.mock('@/data/alerts', () => ({ useReadyAlerts: jest.fn(), useCallAlerts: jest.fn(), useSeatedAlerts: jest.fn(), useNewOrderSound: jest.fn() }));
jest.mock('@/data/discover', () => ({ discoverWithRetry: async () => mock.found }));
jest.mock('@/data/voice/engine', () => ({ speechEngine: () => ({}), micAllowed: async () => true }));
jest.mock('expo-audio', () => ({ requestRecordingPermissionsAsync: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mock.params,
  useFocusEffect: (effect: EffectCallback) => jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]),
}));

/** `plain`: what this phone remembered from last time; the screen then runs under the same sync as in the app. */
const open = async (ui: ReactElement, { plain, role = 'waiter', mode = 'waiter' as string | null }: { plain: boolean; role?: string; mode?: string | null }) => {
  await SecureStore.setItemAsync('aethera-pos.plain', plain ? '1' : '0');
  mock.off = plain ? TABLES_ONLY : undefined;
  mockSaved.staff = { ...mockSaved.staff, role };
  mockSaved.mode = mode;
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false }, mutations: { gcTime: Infinity } } });
  return render(
    <PlainProvider>
      <I18nProvider>
        <QueryClientProvider client={client}>
          <PlainMode />
          {ui}
        </QueryClientProvider>
      </I18nProvider>
    </PlainProvider>,
  );
};

beforeEach(() => {
  Object.assign(mock, { off: undefined, down: false, freeTable: true, busy: null, own: MINE, alerts: [ALERT], params: {}, found: null, dishes: [DISH], order: ORDER, mine: [] });
  mockSaved.menu = false;
  mock.addStaff = jest.fn(async () => ({}));
  jest.clearAllMocks();
});

describe('the switch itself', () => {
  function Probe() {
    return <Text variant="body">{usePlain() ? 'plain' : 'usual'}</Text>;
  }

  it('turns on from the kassaʼs answer, and off again for a kassa that switched nothing off', async () => {
    mockSaved.mode = 'waiter';
    const on = await open(<Probe />, { plain: true });
    await waitFor(() => expect(on.getByText('plain')).toBeTruthy());
    expect(await SecureStore.getItemAsync('aethera-pos.plain')).toBe('1');
    await on.unmount();
    const off = await open(<Probe />, { plain: false });
    await waitFor(() => expect(off.getByText('usual')).toBeTruthy());
  });

  it('stays as it was while the kassa does not answer: the words must not change because the Wi-Fi is down', async () => {
    mock.down = true;
    const screen = await open(<Probe />, { plain: true });
    await waitFor(() => expect(screen.getByText('plain')).toBeTruthy());
    expect(await SecureStore.getItemAsync('aethera-pos.plain')).toBe('1');
  });
});

it('a menu tablet asks the kassa nothing: it is refused everything but the menu (403), every ten seconds for ever', async () => {
  mockSaved.menu = true;
  const health = jest.spyOn(mockApi as { health: () => Promise<object> }, 'health');
  const screen = await open(<Text variant="body">menyu</Text>, { plain: false });
  await waitFor(() => expect(screen.getByText('menyu')).toBeTruthy());
  expect(health).not.toHaveBeenCalled();
  health.mockRestore();
});

describe('sign-in', () => {
  const kassa = (plain: boolean) => ({ address: { host: 'h', port: 1 }, phoneLogin: true, restaurant: 'Sinov', pairing: !plain, plain });

  it('shows phone, PIN and «Kirish» alone; the other ways wait behind one link', async () => {
    mock.found = kassa(true);
    const screen = await open(<SignInScreen />, { plain: true });
    await waitFor(() => expect(screen.getByText(uz['signin.pinHelp'])).toBeTruthy());
    expect(screen.getByLabelText(uz['signin.phone'])).toBeTruthy();
    expect(screen.queryByText(uz['remote.link'])).toBeNull();
    expect(screen.queryByText(uz['connect.demo'])).toBeNull();
    await fireEvent.press(screen.getByText(uz['signin.other']));
    expect(screen.getByText(uz['remote.link'])).toBeTruthy();
    expect(screen.getByText(uz['connect.demo'])).toBeTruthy();
  });

  it('keeps the demo on the first view for everyone else (the store reviewers start there)', async () => {
    mock.found = kassa(false);
    const screen = await open(<SignInScreen />, { plain: false });
    await waitFor(() => expect(screen.getByLabelText(uz['signin.phone'])).toBeTruthy());
    for (const key of ['signin.other', 'remote.link', 'connect.demo'] as const) expect(screen.getByText(uz[key])).toBeTruthy();
    expect(screen.queryByText(uz['signin.pinHelp'])).toBeNull();
  });

  it('tells what to do when nothing was found, in words without «kassa»', async () => {
    const screen = await open(<SignInScreen />, { plain: true });
    await waitFor(() => expect(screen.getByText(plainText('signin.notFound'))).toBeTruthy());
    expect(screen.getByText(uz['signin.retry'])).toBeTruthy();
    expect(screen.queryByText(uz['connect.demo'])).toBeNull();
  });

  it('PIN pad: no Telegram code and no word on roles; the usual pad keeps both', async () => {
    const plain = await open(<LoginScreen />, { plain: true });
    await waitFor(() => expect(plain.getByText(plainText('login.otherServer'))).toBeTruthy());
    expect(plain.queryByText(uz['login.telegram'])).toBeNull();
    expect(plain.queryByText(uz['login.roleHint'])).toBeNull();
    await plain.unmount();
    const usual = await open(<LoginScreen />, { plain: false });
    await waitFor(() => expect(usual.getByText(uz['login.telegram'])).toBeTruthy());
    expect(usual.getByText(uz['login.roleHint'])).toBeTruthy();
  });
});

describe('a waiter’s day', () => {
  it('names a busy table «Band» with its waiter, not a sum', async () => {
    const screen = await open(<WaiterHomeScreen />, { plain: true });
    await waitFor(() => expect(screen.getByText(uz['waiter.busy'])).toBeTruthy());
    expect(screen.queryByText(/40 000/)).toBeNull();
    await screen.unmount();
    const usual = await open(<WaiterHomeScreen />, { plain: false });
    await waitFor(() => expect(usual.getByText(/40.000/)).toBeTruthy());
    expect(usual.queryByText(uz['waiter.busy'])).toBeNull();
  });

  it('leads a manager back to the home page from the tables; a waiter has nowhere to go back to', async () => {
    const boss = await open(<WaiterHomeScreen />, { plain: true, role: 'manager' });
    await waitFor(() => expect(boss.getByLabelText('back')).toBeTruthy());
    await fireEvent.press(boss.getByLabelText('back'));
    expect(mockSession.setMode).toHaveBeenCalledWith(null);
    // «Sozlamalar» and «Nazorat» are big rows on that home page; here they would be the same thing twice.
    expect(boss.queryByLabelText(uz['settings.title'])).toBeNull();
    await boss.unmount();
    const waiter = await open(<WaiterHomeScreen />, { plain: true });
    await waitFor(() => expect(waiter.getByText(uz['waiter.busy'])).toBeTruthy());
    expect(waiter.queryByLabelText('back')).toBeNull();
    expect(waiter.getByLabelText(uz['settings.title'])).toBeTruthy();
  });

  it('Androidʼs own back leads a manager home too, it does not close the app; a waiter leaves the app as on any first page', async () => {
    const remove = jest.fn();
    const listen = jest.spyOn(BackHandler, 'addEventListener').mockReturnValue({ remove });
    const boss = await open(<WaiterHomeScreen />, { plain: true, role: 'manager' });
    await waitFor(() => expect(listen).toHaveBeenCalledWith('hardwareBackPress', expect.any(Function)));
    mockSession.setMode.mockClear();
    expect((listen.mock.calls.at(-1)![1] as () => boolean)()).toBe(true); // handled here: Android does nothing more
    expect(mockSession.setMode).toHaveBeenCalledWith(null);
    await boss.unmount();
    expect(remove).toHaveBeenCalled(); // no longer in the way on the next page
    listen.mockClear();
    const waiter = await open(<WaiterHomeScreen />, { plain: true });
    await waitFor(() => expect(waiter.getByText(uz['waiter.busy'])).toBeTruthy());
    expect(listen).not.toHaveBeenCalled();
    listen.mockRestore();
  });

  it('without a connection says where the tables went, once: the strip on top names the Wi-Fi', async () => {
    mock.down = true;
    const screen = await open(<WaiterHomeScreen />, { plain: true });
    await waitFor(() => expect(screen.getByText(uz['waiter.tablesOffline'])).toBeTruthy());
    expect(screen.queryByText(plainText('error.network'))).toBeNull();
    await screen.unmount();
    const usual = await open(<WaiterHomeScreen />, { plain: false });
    await waitFor(() => expect(usual.getByText(uz['error.network'])).toBeTruthy());
  });

  it('keeps the whole table number at the phoneʼs largest text, where it used to end as «S…»', async () => {
    const screen = await open(<WaiterHomeScreen />, { plain: true });
    await waitFor(() => expect(screen.getByText(uz['waiter.busy'])).toBeTruthy());
    expect(screen.getByText('Stol 5').props).toMatchObject({ maxFontSizeMultiplier: PLAIN_MAX_FONT_SCALE, adjustsFontSizeToFit: true });
    await screen.unmount();
    const usual = await open(<WaiterHomeScreen />, { plain: false });
    await waitFor(() => expect(usual.getByText('Stol 5')).toBeTruthy());
    expect(usual.getByText('Stol 5').props.maxFontSizeMultiplier).toBeUndefined();
  });

  it('says that the order is not saved yet when the kassa did not answer, and sends the same one on the next press', async () => {
    mock.params = { id: 'o1' };
    mock.addItems = jest.fn(async () => {
      throw new NetworkError('timeout');
    });
    const screen = await open(<MenuScreen />, { plain: true });
    await waitFor(() => expect(screen.getByLabelText('Osh')).toBeTruthy());
    await fireEvent.press(screen.getByLabelText('Osh'));
    await fireEvent.press(screen.getByText(/Savatga qoʻshish/));
    await fireEvent.press(screen.getByLabelText(uz['cart.title']));
    await fireEvent.press(screen.getByText(/^Buyurtmani saqlash/));
    await waitFor(() => expect(screen.getByText(uz['cart.notSaved'])).toBeTruthy());
    // What happened, that the dishes are still there, and what to do.
    expect(uz['cart.notSaved']).toMatch(/saqlanmadi.*savatda turibdi.*yana bosing/);
    // «Buyurtma shu ilovada saqlanadi» next to it would say the opposite.
    expect(screen.queryByText(uz['cart.keepNote'])).toBeNull();
    await fireEvent.press(screen.getByText(/^Buyurtmani saqlash/));
    await waitFor(() => expect(mock.addItems).toHaveBeenCalledTimes(2));
    expect(mock.addItems.mock.calls[1]).toEqual(mock.addItems.mock.calls[0]);
  });

  it('saves an order and says that no kitchen receives it; elsewhere it is sent to the kitchen', async () => {
    mock.params = { id: 'o1' };
    const addOne = async (plain: boolean) => {
      const screen = await open(<MenuScreen />, { plain });
      await waitFor(() => expect(screen.getByLabelText('Osh')).toBeTruthy());
      await fireEvent.press(screen.getByLabelText('Osh'));
      await fireEvent.press(screen.getByText(/Savatga qoʻshish/));
      await fireEvent.press(screen.getByLabelText(uz['cart.title']));
      return screen;
    };
    const plain = await addOne(true);
    expect(plain.getByText(/^Buyurtmani saqlash/)).toBeTruthy();
    expect(plain.getByText(uz['cart.keepNote'])).toBeTruthy();
    expect(plain.queryByText(/Oshxonaga yuborish ·/)).toBeNull();
    await plain.unmount();
    const usual = await addOne(false);
    expect(usual.getByText(/^Oshxonaga yuborish/)).toBeTruthy();
    expect(usual.queryByText(uz['cart.keepNote'])).toBeNull();
  });

  it('shows one total when nothing is added to it', async () => {
    mock.params = { id: 'o1' };
    const plain = await open(<OrderScreen />, { plain: true });
    await waitFor(() => expect(plain.getByText(uz['order.total'])).toBeTruthy());
    expect(plain.queryByText(uz['order.subtotal'])).toBeNull();
    expect(plain.getByText(plainText('status.new'))).toBeTruthy();
    await plain.unmount();
    const usual = await open(<OrderScreen />, { plain: false });
    await waitFor(() => expect(usual.getByText(uz['order.subtotal'])).toBeTruthy());
  });

  it('has no «Olib bordim» to press where no kitchen screen waits for it; a wrong dish can still be cancelled', async () => {
    mock.params = { id: 'o1' };
    const plain = await open(<OrderScreen />, { plain: true });
    await waitFor(() => expect(plain.getByText(uz['order.void'])).toBeTruthy());
    expect(plain.queryByText(uz['order.served'])).toBeNull();
    // Nor is he told that it was not pressed.
    await fireEvent.press(plain.getByText(uz['order.free']));
    expect(plain.getByText(uz['order.freeHint'])).toBeTruthy();
    expect(plain.queryByText(/Olib bordim/)).toBeNull();
    await plain.unmount();
    const usual = await open(<OrderScreen />, { plain: false });
    await waitFor(() => expect(usual.getByText(uz['order.served'])).toBeTruthy());
  });
});

/** Sinov on hand-over day: the real menu is not entered yet, so «Taom qoʻshish» led to an empty page. */
describe('a restaurant whose menu is not entered yet', () => {
  const EMPTY = { ...ORDER, items: [], subtotal: 0, total: 0 };
  const orderPage = async (dishes: object[] | null, { plain = true, order = EMPTY as object } = {}) => {
    Object.assign(mock, { params: { id: 'o1' }, dishes, order });
    const screen = await open(<OrderScreen />, { plain });
    await waitFor(() => expect(screen.getByText('Stol 6')).toBeTruthy());
    return screen;
  };

  it.each([
    ['no dish at all', []],
    ['every dish switched off', [{ ...DISH, active: false }]],
  ])('%s: the table is open, and the one button frees it', async (_what, dishes) => {
    const screen = await orderPage(dishes);
    await waitFor(() => expect(screen.getByText(uz['order.opened'])).toBeTruthy());
    expect(screen.queryByText(uz['order.addDishes'])).toBeNull();
    expect(screen.getAllByText(uz['order.free'])).toHaveLength(1);
    await fireEvent.press(screen.getByText(uz['order.free']));
    expect(screen.getByText('Stol 6 boʻshadimi?')).toBeTruthy();
  });

  it.each([
    ['a menu with dishes', [DISH]],
    ['a menu whose only dish is sold out today', [{ ...DISH, active: false, stopped: true }]],
    ['a menu that could not be read (that is not «no dishes»)', null],
  ])('%s: «Taom qoʻshish» stays the main button', async (_what, dishes) => {
    const screen = await orderPage(dishes);
    await waitFor(() => expect(screen.getByText(uz['order.free'])).toBeTruthy());
    expect(screen.getByText(uz['order.addDishes'])).toBeTruthy();
    expect(screen.getByText(uz['order.empty'])).toBeTruthy();
    expect(screen.queryByText(uz['order.opened'])).toBeNull();
  });

  it('still shows the dishes of an older order', async () => {
    const screen = await orderPage([], { order: ORDER });
    await waitFor(() => expect(screen.queryByText(uz['order.addDishes'])).toBeNull());
    expect(screen.getByText(/Osh/)).toBeTruthy();
    expect(screen.getByText(uz['order.total'])).toBeTruthy();
    expect(screen.queryByText(uz['order.opened'])).toBeNull();
  });

  it('has no voice order either: nothing on it could be found', async () => {
    Object.assign(mock, { params: { id: 'o1' }, dishes: [] });
    const empty = await open(<MenuScreen />, { plain: true });
    await waitFor(() => expect(empty.getByText(uz['menu.empty'])).toBeTruthy());
    expect(empty.queryByLabelText(plainText('voice.title'))).toBeNull();
    await empty.unmount();
    mock.dishes = [DISH];
    const entered = await open(<MenuScreen />, { plain: true });
    await waitFor(() => expect(entered.getByLabelText(plainText('voice.title'))).toBeTruthy());
  });

  it('«Buyurtmalarim» says «Band», not «0 soʻm»', async () => {
    mock.mine = [EMPTY];
    const orders = async (plain: boolean) => {
      const screen = await open(<WaiterHomeScreen />, { plain });
      await fireEvent.press(screen.getByText(plain ? plainText('waiter.myOrders') : uz['waiter.myOrders']));
      await waitFor(() => expect(screen.getByLabelText('Stol 6')).toBeTruthy());
      return screen;
    };
    const plain = await orders(true);
    expect(plain.getByText(uz['waiter.busy'])).toBeTruthy();
    expect(plain.queryByText(/^0\s/)).toBeNull();
    await plain.unmount();
    const usual = await orders(false);
    expect(usual.getByText(uz['waiter.noDishes'])).toBeTruthy();
  });

  it('changes nothing for a restaurant that is not in plain mode (Namuna)', async () => {
    const page = await orderPage([], { plain: false });
    await waitFor(() => expect(page.getByText(uz['order.addDishes'])).toBeTruthy());
    expect(page.getByText(uz['order.empty'])).toBeTruthy();
  });
});

describe('«Ofitsiant kelmadi» opened by a waiter', () => {
  it('says the table, how long and to go there; the one button opens the table', async () => {
    mock.params = { table: 'Stol 5', at: ago(3) };
    const screen = await open(<SignalScreen />, { plain: true });
    await waitFor(() => expect(screen.getByText(uz['waiter.open'])).toBeTruthy());
    expect(screen.getByText('Stol 5')).toBeTruthy();
    expect(screen.getByText(translate('uz', 'signal.waitAtLeast', { n: 3 }))).toBeTruthy();
    await fireEvent.press(screen.getByText(uz['waiter.open']));
    // The sheet's own button; the page's stays under it.
    await waitFor(() => expect(screen.getAllByText(uz['waiter.open'])).toHaveLength(2));
    await fireEvent.press(screen.getAllByText(uz['waiter.open'])[0]!);
    await waitFor(() => expect(mockApi.openOrder).toHaveBeenCalledWith('t1', 2));
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/waiter/order/[id]', params: { id: 'new' } }));
  });

  it('says «Ofitsiant keldi» and who, once a colleague opened the table', async () => {
    mock.busy = { id: 'o9', total: 0, waiter_id: 'w2', waiter_name: 'Malika', opened_at: ago(1) };
    mock.params = { table: 'Stol 5', at: ago(3) };
    const screen = await open(<SignalScreen />, { plain: true });
    await waitFor(() => expect(screen.getByText(uz['signal.served'])).toBeTruthy());
    expect(screen.getByText(translate('uz', 'signal.cameWho', { name: 'Malika' }))).toBeTruthy();
    expect(screen.queryByText(/kutmoqda/)).toBeNull();
    await fireEvent.press(screen.getByText(uz['signal.toTables']));
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/waiter');
  });

  it('goes to my own open order at that table', async () => {
    mock.params = { table: 'Stol 6', at: ago(3) };
    const screen = await open(<SignalScreen />, { plain: true });
    await waitFor(() => expect(screen.getByText(uz['signal.toOrder'])).toBeTruthy());
    await fireEvent.press(screen.getByText(uz['signal.toOrder']));
    expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/waiter/order/[id]', params: { id: 'o1' } });
  });

  it('is never a dead end: with the kassa unreachable the sentence stands and the button leads to the tables', async () => {
    mock.down = true;
    mock.params = { table: 'Stol 5', at: ago(3) };
    const screen = await open(<SignalScreen />, { plain: true });
    await waitFor(() => expect(screen.getByText(translate('uz', 'signal.waitAtLeast', { n: 3 }))).toBeTruthy());
    expect(screen.getByText(uz['signal.toTables'])).toBeTruthy();
  });

  it('an old message says when it came, not that guests still wait', async () => {
    mock.params = { table: 'Stol 5', at: ago(45) };
    const screen = await open(<SignalScreen />, { plain: true });
    await waitFor(() => expect(screen.getByText(/Bu xabar soat/)).toBeTruthy());
    expect(screen.queryByText(/kutmoqda/)).toBeNull();
  });
});

/** New guests at a table whose last bill the waiter forgot to end: their dishes must not join it. */
describe('«Mehmon oʻtirdi» at a table that still has the earlier guests’ bill', () => {
  const seated = async (bill: Partial<Busy>, { plain = true } = {}) => {
    mock.own = { ...MINE, ...bill };
    mock.params = { table: 'Stol 6', at: ago(1), kind: 'table_seated' };
    const screen = await open(<SignalScreen />, { plain });
    await waitFor(() => expect(screen.queryByText(uz['signal.toTables'])).toBeNull());
    return screen;
  };

  it('says so, and the one button frees the table; then it opens it for the new guests', async () => {
    const screen = await seated({ opened_at: ago(70) });
    await waitFor(() => expect(screen.getByText(uz['signal.earlier'])).toBeTruthy());
    expect(screen.queryByText(uz['signal.toOrder'])).toBeNull();
    expect(screen.queryByText(uz['signal.greet'])).toBeNull();
    await fireEvent.press(screen.getByText(uz['order.free']));
    // Never without the question: the camera may be wrong, and the same guests may still sit there.
    expect(mockApi.freeTable).not.toHaveBeenCalled();
    expect(screen.getByText('Stol 6 boʻshadimi?')).toBeTruthy();
    await fireEvent.press(screen.getByText(uz['order.freeYes']));
    await waitFor(() => expect(screen.getByText(uz['waiter.open'])).toBeTruthy());
    expect(mockApi.freeTable).toHaveBeenCalledWith('o1');
    expect(screen.getByText(uz['signal.greet'])).toBeTruthy();
    expect(screen.queryByText(uz['order.free'])).toBeNull();
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it('a bill opened just before the message is theirs: the camera needs half a minute to be sure, the waiter does not', async () => {
    const screen = await seated({ opened_at: ago(3) });
    await waitFor(() => expect(screen.getByText(uz['signal.toOrder'])).toBeTruthy());
    expect(screen.getByText(uz['signal.greet'])).toBeTruthy();
    expect(screen.queryByText(uz['order.free'])).toBeNull();
  });

  it('changes nothing where the kassa ends the bills', async () => {
    mock.freeTable = false;
    const screen = await seated({ opened_at: ago(70) }, { plain: false });
    await waitFor(() => expect(screen.getByText(uz['signal.toOrder'])).toBeTruthy());
    expect(screen.queryByText(uz['order.free'])).toBeNull();
    expect(screen.getByText(uz['signal.greet'])).toBeTruthy();
  });

  it('a colleague’s bill is not his to end: he is led to the tables as before', async () => {
    mock.own = { ...MINE, waiter_id: 'w2', waiter_name: 'Malika', opened_at: ago(70) };
    mock.params = { table: 'Stol 6', at: ago(1), kind: 'table_seated' };
    const screen = await open(<SignalScreen />, { plain: true });
    await waitFor(() => expect(screen.getByText(uz['signal.toTables'])).toBeTruthy());
    expect(screen.queryByText(uz['order.free'])).toBeNull();
  });
});

describe('the manager and the director', () => {
  it('«Nazorat» opened before the first answer says that there is no connection, never an empty page', async () => {
    mock.down = true;
    const screen = await open(<ControlScreen />, { plain: true, role: 'manager', mode: null });
    await waitFor(() => expect(screen.getByText(plainText('error.network'))).toBeTruthy());
    // One tab alone is a button that does nothing: online it is not drawn either.
    expect(screen.queryByText(uz['control.tabCamera'])).toBeNull();
  });

  it('«Nazorat» shows the table and one sentence, never a camera code or the cameraʼs own text', async () => {
    const screen = await open(<ControlScreen />, { plain: true, role: 'manager', mode: null });
    await waitFor(() => expect(screen.getByText('Stol 5')).toBeTruthy());
    expect(screen.getByText(uz['signal.noWaiter'])).toBeTruthy();
    expect(screen.getByText(plainText('control.clip'))).toBeTruthy();
    expect(screen.queryByText(/nvr1|GIF|6:48/)).toBeNull();
    await screen.unmount();
    const usual = await open(<ControlScreen />, { plain: false, role: 'manager', mode: null });
    await waitFor(() => expect(usual.getByText(uz['control.tabCamera'])).toBeTruthy());
    await fireEvent.press(usual.getByText(uz['control.tabCamera']));
    await waitFor(() => expect(usual.getByText(ALERT.title)).toBeTruthy());
    expect(usual.getByText(ALERT.text)).toBeTruthy();
    expect(usual.getByText(/nvr1-ch17/)).toBeTruthy();
  });

  describe('a message page', () => {
    const manifest = (over: object) => ({
      version: 1, table: 'Stol 5', seated_at: ago(6), signal_at: ago(3), status: 'open', closed_kind: null, closed_reason: null, dalil: null,
      gifs: [{ wait_s: 408, wait: '6:48', gif: 'stol5-0648.gif', gif_s: 12.5, covered_s: 60, from_s: 348, speed: '5x' }], ...over,
    });
    const show = async (body: object | null, plain = true) => {
      mock.params = { id: 'a1' };
      global.fetch = jest.fn(async () => {
        if (!body) throw new TypeError('Network request failed');
        return { ok: true, status: 200, json: async () => body };
      }) as unknown as typeof fetch;
      return open(<SignalScreen />, { plain, role: 'manager', mode: null });
    };

    it('while they wait: the table, whole minutes, send a waiter, «Koʻrdim» — no «GIF», seconds or codes', async () => {
      const screen = await show(manifest({}));
      await waitFor(() => expect(screen.getByText(translate('uz', 'signal.minutes', { n: 6 }))).toBeTruthy());
      expect(screen.getByText('Stol 5')).toBeTruthy();
      expect(screen.getByText(uz['signal.sendWaiter'])).toBeTruthy();
      expect(screen.getByText(uz['control.ack'])).toBeTruthy();
      expect(screen.queryByText(/GIF|\d:\d\d\b.*—|12[.,]5|nvr1/)).toBeNull();
    });

    it('once a waiter came: says so and how long they waited, asks to send nobody', async () => {
      const screen = await show(manifest({ status: 'closed', closed_kind: 'served', closed_reason: 'Ofitsiant keldi (6:48)' }));
      await waitFor(() => expect(screen.getByText(uz['signal.served'])).toBeTruthy());
      expect(screen.getByText(translate('uz', 'signal.waited', { n: 6 }))).toBeTruthy();
      expect(screen.queryByText(uz['signal.sendWaiter'])).toBeNull();
    });

    it('with the camera unreachable still says what happened and where the video opens', async () => {
      const screen = await show(null);
      await waitFor(() => expect(screen.getByText(plainText('signal.clipOffline'))).toBeTruthy());
      expect(screen.getByText(uz['signal.noWaiter'])).toBeTruthy();
      expect(screen.getByText(uz['signal.sendWaiter'])).toBeTruthy();
    });

    it.each([true, false])('a kitchen event (plain: %s) is about a place: its title and video, nobody «waited» and nothing «closed»', async (plain) => {
      mock.alerts = [{ ...ALERT, kind: 'cutlery_pocket', table: null, zone: 'Salat oshxonasi', title: 'Tekshiring: qoshiq-vilka', text: '17:32:10 · quti yonida' }];
      const event = manifest({ table: null, seated_at: null, status: 'closed', gifs: [{ wait_s: 0, wait: '0:00', gif: 'stol5-0000.gif', gif_s: 6, covered_s: 12, speed: '2x' }] });
      const screen = await show(event, plain);
      await waitFor(() => expect(screen.getByLabelText('Tekshiring: qoshiq-vilka')).toBeTruthy()); // the GIF itself
      expect(screen.getByText(uz['control.ack'])).toBeTruthy();
      for (const word of [uz['signal.closed'], plainText('signal.closed'), uz['signal.served'], uz['signal.noWaiter'], uz['signal.sendWaiter']]) {
        expect(screen.queryByText(word)).toBeNull();
      }
    });

    it('is the same page as before for a restaurant without plain mode', async () => {
      const screen = await show(manifest({}), false);
      await waitFor(() => expect(screen.getByText(ALERT.title)).toBeTruthy());
      await waitFor(() => expect(screen.getByText(uz['signal.detail'])).toBeTruthy());
      expect(screen.getByText(translate('uz', 'signal.sameTable', { table: 'Stol 5' }))).toBeTruthy();
      expect(screen.queryByText(uz['signal.sendWaiter'])).toBeNull();
    });
  });

  it('home page: Nazorat, Stollar, Xodimlar, in this order', async () => {
    const screen = await open(<ModeScreen />, { plain: true, role: 'admin', mode: null });
    await waitFor(() => expect(screen.getByText(plainText('mode.waiter'))).toBeTruthy());
    const order = screen.getAllByText(/^(Nazorat|Stollar|Xodimlar)$/).map((node) => String(node.props.children));
    expect(order).toEqual(['Nazorat', 'Stollar', 'Xodimlar']);
  });

  it('Sozlamalar: no address, devices or «Kassadan uzish»; elsewhere all of them', async () => {
    const screen = await open(<SettingsScreen />, { plain: true, role: 'admin', mode: null });
    await waitFor(() => expect(screen.getByText(uz['settings.restaurant'])).toBeTruthy());
    for (const key of ['settings.server', 'settings.forget', 'devices.title', 'control.title', 'staff.title'] as const) expect(screen.queryByText(uz[key])).toBeNull();
    expect(screen.getByText(plainText('settings.logout'))).toBeTruthy();
    await screen.unmount();
    const usual = await open(<SettingsScreen />, { plain: false, role: 'admin', mode: null });
    for (const key of ['settings.server', 'settings.forget', 'devices.title', 'control.title', 'staff.title'] as const)
      await waitFor(() => expect(usual.getByText(uz[key])).toBeTruthy());
  });
});

describe('Xodimlar', () => {
  const add = async () => {
    const screen = await open(<StaffScreen />, { plain: true, role: 'manager', mode: null });
    await waitFor(() => expect(screen.getByText(uz['staff.add'])).toBeTruthy());
    await fireEvent.press(screen.getByText(uz['staff.add']));
    await fireEvent.changeText(screen.getByLabelText(uz['staff.name']), 'Aziz');
    return screen;
  };

  it('a new waiter is a name and a phone; the first PIN is said before saving', async () => {
    const screen = await add();
    expect(screen.queryByLabelText(uz['staff.pinNew'])).toBeNull();
    // Nobody was deleted yet: no button to an empty page.
    expect(screen.queryByText(plainText('staff.viewDeleted', { n: 0 }))).toBeNull();
    // Without a phone nobody could sign in: nothing is saved.
    await fireEvent.press(screen.getByText(uz['staff.save']));
    expect(mock.addStaff).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText(plainText('staff.phone')), '90 123 45 67');
    expect(screen.getByText(plainText('staff.pinFromPhone', { pin: '4567' }))).toBeTruthy();
    await fireEvent.press(screen.getByText(uz['staff.save']));
    await waitFor(() => expect(mock.addStaff).toHaveBeenCalledWith(expect.objectContaining({ name: 'Aziz', phone: '901234567', pin: '4567' })));
  });

  it('asks for a PIN only when the kassa says that one is taken', async () => {
    mock.addStaff = jest.fn(async () => {
      throw new ApiError(409, { error: { code: 'pin_taken', message: 'Bu PIN band, boshqasini tanlang' } });
    });
    const screen = await add();
    await fireEvent.changeText(screen.getByLabelText(plainText('staff.phone')), '90 123 45 67');
    await fireEvent.press(screen.getByText(uz['staff.save']));
    await waitFor(() => expect(screen.getByLabelText(uz['staff.pinNew'])).toBeTruthy());
    // Nobody typed that PIN, so «Bu PIN band» alone would mean nothing; and the taken one is no longer promised.
    expect(screen.getByText(uz['staff.pinPhoneTaken'])).toBeTruthy();
    expect(screen.queryByText(plainText('staff.pinFromPhone', { pin: '4567' }))).toBeNull();

    // The same number again would only be refused again: a PIN first, then it is saved with that one.
    mock.addStaff.mockClear();
    await fireEvent.press(screen.getByText(uz['staff.save']));
    expect(mock.addStaff).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText(uz['staff.pinNew']), '8642');
    await fireEvent.press(screen.getByText(uz['staff.save']));
    await waitFor(() => expect(mock.addStaff).toHaveBeenCalledWith(expect.objectContaining({ phone: '901234567', pin: '8642' })));
  });

  it('a manager, who may only have waiters, is not asked to choose a role; the director is', async () => {
    const boss = await open(<StaffScreen />, { plain: true, role: 'manager', mode: null });
    await waitFor(() => expect(boss.getByText('Olim')).toBeTruthy());
    await fireEvent.press(boss.getByText('Olim'));
    await waitFor(() => expect(boss.getByText(uz['staff.edit'])).toBeTruthy());
    expect(boss.queryByText(uz['staff.role'])).toBeNull();
    await boss.unmount();
    const director = await open(<StaffScreen />, { plain: true, role: 'admin', mode: null });
    await waitFor(() => expect(director.getByText('Olim')).toBeTruthy());
    await fireEvent.press(director.getByText('Olim'));
    await waitFor(() => expect(director.getByText(uz['staff.role'])).toBeTruthy());
  });

  it('a corrected phone number needs no PIN after all', async () => {
    mock.addStaff = jest.fn(async () => {
      throw new ApiError(409, { error: { code: 'pin_taken', message: 'Bu PIN band, boshqasini tanlang' } });
    });
    const screen = await add();
    await fireEvent.changeText(screen.getByLabelText(plainText('staff.phone')), '90 123 45 67');
    await fireEvent.press(screen.getByText(uz['staff.save']));
    await waitFor(() => expect(screen.getByText(uz['staff.pinPhoneTaken'])).toBeTruthy());
    await fireEvent.changeText(screen.getByLabelText(plainText('staff.phone')), '90 123 45 68');
    expect(screen.queryByText(uz['staff.pinPhoneTaken'])).toBeNull();
    expect(screen.queryByLabelText(uz['staff.pinNew'])).toBeNull();
    expect(screen.getByText(plainText('staff.pinFromPhone', { pin: '4568' }))).toBeTruthy();
  });
});

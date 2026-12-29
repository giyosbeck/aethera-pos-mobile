import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import BatchesRoute from '@/app/batches';
import PurchasesRoute from '@/app/purchases';
import SalesRoute from '@/app/sales';
import StopListRoute from '@/app/stop-list';
import BronRoute from '@/app/waiter/bron';
import { I18nProvider } from '@/i18n';
import { uz } from '@/i18n/dictionary';

import ControlScreen from './control';
import KitchenScreen from './kitchen';
import ModeScreen from './mode';
import SettingsScreen from './settings';
import StaffScreen from './staff';
import WaiterHomeScreen from './waiter-home';

/**
 * One app, two restaurants (owner 2026-12-25): Sinov bought table and waiter control only, so its kassa switches
 * the rest off; Namuna's kassa sends no list and must look exactly as before. Rendered per role on the real screens.
 */
const TABLES_ONLY = ['purchases', 'batches', 'pairing', 'calls', 'ratings', 'kitchen', 'stoplist', 'sales', 'bron', 'report', 'bills', 'cashier'];

const RESERVATION = { id: 'b1', day: '2026-12-26', time: '19:00', guests: 6, name: 'Aziz', phone: null, warn: true };
const DISH = { id: 'm', name_uz: 'Osh', name_ru: 'Плов', station: 'osh', target_min: 10, active: true, stopped: false, portions: [{ id: 'p', name_uz: '1', name_ru: '1', price: 1 }] };
/** `down`: `/v1/health` fails while the other routes answer (a Wi-Fi that is still coming up). */
const mockServer = { off: undefined as string[] | undefined, down: false, asked: [] as string[], reservation: null as object | null };
const mockSaved = { staff: { id: 's', name: 'Sardor', role: 'admin' }, mode: null as string | null, server: { host: 'h', port: 1 } };
const mockPush = jest.fn();
const mockSetMode = jest.fn();
const mockApi = new Proxy(
  {},
  {
    get: (_target, name: string) => async () => {
      mockServer.asked.push(name);
      if (name === 'health') {
        if (mockServer.down) throw Object.assign(new Error('x'), { status: 0 });
        return { ok: true, version: '0.1.20', restaurant: 'R', server_time: '', role_ladder: 2, ...(mockServer.off ? { features_off: mockServer.off } : {}) };
      }
      if (name === 'staff') return { staff: [{ id: 'c', name: 'Olim', role: 'cook', station: null, active: true, telegram: false }] };
      if (name === 'alerts') return { alerts: [], reports: [], unacked: 0 };
      if (name === 'tables') return { zones: [{ id: 'z', name: 'Zal', tables: [{ id: 't1', name: 'Stol 53', seats: 4, open_order: null, reservation: mockServer.reservation }] }] };
      if (name === 'myOrders') return { orders: [] };
      if (name === 'openCalls') return { calls: [] };
      if (name === 'menu') return { version: 1, categories: [{ id: 'c', name_uz: 'Taomlar', name_ru: 'Блюда', sort: 1, items: [DISH] }] };
      if (name === 'queue') return { items: [] };
      throw Object.assign(new Error('x'), { status: 500 });
    },
  },
);
jest.mock('@/data/session', () => ({ useSession: () => ({ api: mockApi, saved: mockSaved, setMode: mockSetMode, setKitchenStations: jest.fn(), goHome: jest.fn(), logout: jest.fn(), forgetServer: jest.fn() }) }));
jest.mock('@/data/support', () => ({ useSupported: (_what: string, enabled = true) => enabled, useSupportState: () => 'yes' }));
jest.mock('@/data/updates', () => ({ useUpdateInfo: () => ({ runtime: '1', channel: 'c', label: 'l', pending: false, apply: jest.fn() }) }));
jest.mock('@/data/live', () => ({ useLive: () => ({ online: true }), useSubscribe: () => undefined, useLiveEvent: () => undefined }));
jest.mock('@/data/alerts', () => ({ useReadyAlerts: jest.fn(), useCallAlerts: jest.fn(), useSeatedAlerts: jest.fn(), useNewOrderSound: jest.fn() }));
jest.mock('expo-audio', () => ({ requestRecordingPermissionsAsync: jest.fn() }));
jest.mock('expo-keep-awake', () => ({ useKeepAwake: () => undefined }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn(), canDismiss: () => false }), useLocalSearchParams: () => ({}), useFocusEffect: jest.fn() }));

const open = (screen: ReactElement, role: string, off: string[] | undefined) => {
  mockServer.off = off;
  mockServer.asked = [];
  mockSaved.staff = { ...mockSaved.staff, role };
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider>{screen}</I18nProvider>
    </QueryClientProvider>,
  );
};
afterEach(() => {
  mockServer.down = false;
  mockServer.reservation = null;
  mockSaved.mode = null;
  mockSetMode.mockClear();
});

describe('Sozlamalar', () => {
  it.each(['admin', 'manager'])('at Sinov has no Zagotovka, Sotuv or Stop-list for a %s, and keeps Nazorat and Xodimlar', async (role) => {
    const screen = await open(<SettingsScreen />, role, TABLES_ONLY);
    await waitFor(() => expect(mockServer.asked).toContain('health'));
    await waitFor(() => expect(screen.getByText(uz['staff.title'])).toBeTruthy());
    expect(screen.getByText(uz['control.title'])).toBeTruthy();
    for (const key of ['batch.title', 'sales.title', 'stop.title'] as const) expect(screen.queryByText(uz[key])).toBeNull();
  });

  it('keeps all of them for a restaurant that switched nothing off', async () => {
    const screen = await open(<SettingsScreen />, 'admin', undefined);
    for (const key of ['batch.title', 'sales.title', 'stop.title', 'control.title', 'staff.title'] as const)
      await waitFor(() => expect(screen.getByText(uz[key])).toBeTruthy());
  });

  it('shows none of them while the kassa does not answer, instead of everything', async () => {
    mockServer.down = true;
    const screen = await open(<SettingsScreen />, 'admin', TABLES_ONLY);
    await waitFor(() => expect(mockServer.asked).toContain('health'));
    for (const key of ['batch.title', 'sales.title', 'stop.title'] as const) expect(screen.queryByText(uz[key])).toBeNull();
  });
});

describe('Nazorat', () => {
  it('at Sinov opens on the camera alerts, with no tab row and nothing asked for the closed tabs', async () => {
    const screen = await open(<ControlScreen />, 'admin', TABLES_ONLY);
    await waitFor(() => expect(screen.getByText(uz['control.noAlerts'])).toBeTruthy());
    for (const key of ['control.tabReport', 'control.tabBills', 'control.tabOtkaz', 'control.tabRatings', 'control.tabCamera', 'control.sales'] as const)
      expect(screen.queryByText(uz[key])).toBeNull();
    expect(mockServer.asked).not.toEqual(expect.arrayContaining(['dailyReport']));
    expect(mockServer.asked).not.toEqual(expect.arrayContaining(['ratings']));
  });

  it('keeps every tab for a restaurant that switched nothing off, opening on the report', async () => {
    const screen = await open(<ControlScreen />, 'admin', undefined);
    for (const key of ['control.tabReport', 'control.tabBills', 'control.tabOtkaz', 'control.tabRatings', 'control.tabCamera', 'control.sales'] as const)
      await waitFor(() => expect(screen.getByText(uz[key])).toBeTruthy());
    expect(mockServer.asked).toContain('dailyReport');
    expect(screen.queryByText(uz['control.noAlerts'])).toBeNull();
  });
});

describe('Nazorat before the kassa has said what is off', () => {
  it('still offers «Kamera», and it opens the alerts', async () => {
    mockServer.down = true;
    const screen = await open(<ControlScreen />, 'manager', TABLES_ONLY);
    await waitFor(() => expect(screen.getByText(uz['control.tabCamera'])).toBeTruthy());
    expect(screen.queryByText(uz['control.tabReport'])).toBeNull();
    await fireEvent.press(screen.getByText(uz['control.tabCamera']));
    await waitFor(() => expect(screen.getByText(uz['control.noAlerts'])).toBeTruthy());
  });
});

describe('Nazorat pulled down', () => {
  const pull = async (screen: Awaited<ReturnType<typeof open>>) => {
    mockServer.asked = [];
    const list = screen.root!.queryAll((node) => node.props.refreshControl !== undefined)[0]!;
    await act(async () => list.props.refreshControl.props.onRefresh());
    await waitFor(() => expect(mockServer.asked).toContain('alerts'));
  };

  it('asks for the report again only where the restaurant has it', async () => {
    const closed = await open(<ControlScreen />, 'admin', TABLES_ONLY);
    await waitFor(() => expect(closed.getByText(uz['control.noAlerts'])).toBeTruthy());
    await pull(closed);
    expect(mockServer.asked).not.toEqual(expect.arrayContaining(['dailyReport']));
    expect(mockServer.asked).not.toEqual(expect.arrayContaining(['ratings']));

    const full = await open(<ControlScreen />, 'admin', undefined);
    await waitFor(() => expect(full.getByText(uz['control.tabReport'])).toBeTruthy());
    await pull(full);
    expect(mockServer.asked).toEqual(expect.arrayContaining(['dailyReport', 'ratings']));
  });
});

describe('Bosh sahifa (manager, director)', () => {
  const GONE = ['purchase.title', 'batch.title', 'stop.title', 'kitchen.title'] as const;

  it('at Sinov has only the tables, Nazorat and Xodimlar', async () => {
    const screen = await open(<ModeScreen />, 'manager', TABLES_ONLY);
    await waitFor(() => expect(screen.getByText(uz['control.title'])).toBeTruthy());
    expect(screen.getByText(uz['staff.title'])).toBeTruthy();
    for (const key of GONE) expect(screen.queryByText(uz[key])).toBeNull();
  });

  it('keeps every tile for a restaurant that switched nothing off', async () => {
    const screen = await open(<ModeScreen />, 'manager', undefined);
    for (const key of ['control.title', 'staff.title', 'batch.title', 'stop.title'] as const)
      await waitFor(() => expect(screen.getByText(uz[key])).toBeTruthy());
  });
});

describe('Oshxona ekrani', () => {
  it('switched off, sends a manager whose phone was left on it back to the hub', async () => {
    mockSaved.mode = 'kitchen';
    await open(<KitchenScreen />, 'manager', TABLES_ONLY);
    await waitFor(() => expect(mockSetMode).toHaveBeenCalledWith(null));
  });

  it('never sends a cook away: it is his only screen, without the buttons of the sections that are off', async () => {
    mockSaved.mode = 'kitchen';
    // Zagotovka left on: its button shows only after the kassa has said what is off.
    const screen = await open(<KitchenScreen />, 'cook', TABLES_ONLY.filter((name) => name !== 'batches'));
    await waitFor(() => expect(screen.getByText(uz['batch.title'])).toBeTruthy());
    expect(screen.queryByText(uz['stop.title'])).toBeNull();
    expect(mockSetMode).not.toHaveBeenCalled();
  });

  it('stays open for a manager, with every button, where nothing is switched off', async () => {
    mockSaved.mode = 'kitchen';
    const screen = await open(<KitchenScreen />, 'manager', undefined);
    for (const key of ['batch.title', 'sales.title', 'stop.title'] as const) await waitFor(() => expect(screen.getByText(uz[key])).toBeTruthy());
    expect(mockSetMode).not.toHaveBeenCalled();
  });
});

describe('Ofitsiant', () => {
  it('at Sinov does not show a reservation left in the kassa, and opens its table without asking about it', async () => {
    mockServer.reservation = RESERVATION;
    const screen = await open(<WaiterHomeScreen />, 'waiter', TABLES_ONLY);
    await waitFor(() => expect(screen.getByText('Stol 53')).toBeTruthy());
    await waitFor(() => expect(screen.queryByText(/19:00/)).toBeNull());
    await fireEvent.press(screen.getByText('Stol 53'));
    await waitFor(() => expect(screen.getByText(uz['waiter.open'])).toBeTruthy());
    expect(screen.queryByText(uz['bron.arrived'])).toBeNull();
  });

  it('shows the reservation, and asks about it first, where nothing is switched off', async () => {
    mockServer.reservation = RESERVATION;
    const screen = await open(<WaiterHomeScreen />, 'waiter', undefined);
    await waitFor(() => expect(screen.getByText(/19:00/)).toBeTruthy());
    await fireEvent.press(screen.getByText('Stol 53'));
    await waitFor(() => expect(screen.getByText(uz['bron.arrived'])).toBeTruthy());
  });

  it('at Sinov sees the tables and my orders, no Bron', async () => {
    const screen = await open(<WaiterHomeScreen />, 'waiter', TABLES_ONLY);
    await waitFor(() => expect(screen.getAllByText(/53/).length).toBeGreaterThan(0));
    expect(screen.getByText(uz['waiter.myOrders'])).toBeTruthy();
    expect(screen.queryByText(uz['bron.title'])).toBeNull();
  });

  it('keeps Bron for a restaurant that switched nothing off', async () => {
    const screen = await open(<WaiterHomeScreen />, 'waiter', undefined);
    await waitFor(() => expect(screen.getByText(uz['bron.title'])).toBeTruthy());
  });
});

describe('Xodimlar', () => {
  it('at Sinov adds waiters and managers only, yet a cook already in the list still opens with his role', async () => {
    const screen = await open(<StaffScreen />, 'admin', TABLES_ONLY);
    await waitFor(() => expect(screen.getByLabelText(uz['staff.add'])).toBeTruthy());
    await fireEvent.press(screen.getByLabelText(uz['staff.add']));
    await waitFor(() => expect(screen.getByText(uz['role.waiter'])).toBeTruthy());
    expect(screen.getByText(uz['role.manager'])).toBeTruthy();
    expect(screen.queryByText(uz['role.cashier'])).toBeNull();
    expect(screen.queryAllByText(uz['role.cook'])).toHaveLength(1); // his own row only
    await fireEvent.press(screen.getByLabelText('Olim'));
    // His role chip is back, and with it the cook's station picker.
    await waitFor(() => expect(screen.getByText(uz['staff.station'])).toBeTruthy());
    expect(screen.queryAllByText(uz['role.cook']).length).toBeGreaterThan(1);
  });

  it('starts a new person on «Menejer» for the director and on «Ofitsiant» for the manager (Namuna)', async () => {
    const chosen = async (role: string) => {
      const screen = await open(<StaffScreen />, role, undefined);
      await waitFor(() => expect(screen.getByLabelText(uz['staff.add'])).toBeTruthy());
      await fireEvent.press(screen.getByLabelText(uz['staff.add']));
      const label = role === 'admin' ? uz['role.manager'] : uz['role.waiter'];
      await waitFor(() => expect(screen.getByRole('tab', { name: label, selected: true })).toBeTruthy());
      const roles = [uz['role.waiter'], uz['role.cook'], uz['role.cashier'], uz['role.manager']];
      const picked = roles.filter((name) => screen.queryByRole('tab', { name, selected: true }) !== null);
      await screen.unmount();
      return picked;
    };
    expect(await chosen('admin')).toEqual([uz['role.manager']]);
    expect(await chosen('manager')).toEqual([uz['role.waiter']]);
  });
});

describe('a switched-off screen reached anyway (old notification, link)', () => {
  it.each([
    ['Sotuv', <SalesRoute key="s" />],
    ['Bron', <BronRoute key="b" />],
    ['Zagotovka', <BatchesRoute key="z" />],
    ['Zakupka', <PurchasesRoute key="p" />],
    ['Stop-list', <StopListRoute key="l" />],
  ])('%s says it is off instead of opening', async (_name, route) => {
    const screen = await open(route, 'admin', TABLES_ONLY);
    await waitFor(() => expect(screen.getByText(uz['section.off'])).toBeTruthy());
  });

  it('opens as before where the restaurant switched nothing off', async () => {
    const screen = await open(<SalesRoute />, 'admin', undefined);
    await waitFor(() => expect(mockServer.asked).toContain('stock'));
    expect(screen.queryByText(uz['section.off'])).toBeNull();
  });
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';

import { I18nProvider } from '@/i18n';
import { uz } from '@/i18n/dictionary';
import { PlainProvider } from '@/theme/plain';

import WaiterHomeScreen from './waiter-home';

/**
 * «Stollar» shows where guests wait for a waiter (PM 2026-12-26): Android puts two camera messages into one line, a tap
 * on it opens only the app, and both messages are gone. The page has to say what they said.
 */
const WAITING = uz['signal.waiting'];
const BILL = { id: 'o1', total: 40000, waiter_id: 'w2', waiter_name: 'Olim', opened_at: '' };

const mock = { camera: {} as Record<string, string>, busy: [] as string[] };
const mockHall = (names: string[]) =>
  names.map((name) => ({
    id: name, name, seats: 4, open_order: mock.busy.includes(name) ? BILL : null, reservation: null,
    ...(mock.camera[name] ? { camera: mock.camera[name] } : {}),
  }));
const mockSaved = {
  staff: { id: 'w1', name: 'Sardor', role: 'waiter' }, mode: 'waiter', server: { host: 'h', port: 1 }, deviceToken: 'd',
  demo: false, remote: null, menu: false,
};
const mockApi = {
  health: async () => ({ ok: true, version: '0.1.21', restaurant: 'R', server_time: '' }),
  tables: async () => ({
    zones: [
      { id: 'b', name: '2-zal', sort: 2, tables: mockHall(['Stol 21', 'Stol 22']) },
      { id: 'a', name: '1-zal', sort: 1, tables: mockHall(['Stol 11', 'Stol 12', 'Stol 13']) },
    ],
  }),
  myOrders: async () => ({ orders: [] }),
  openCalls: async () => ({ calls: [] }),
  menu: async () => ({ version: 1, categories: [] }),
};
jest.mock('@/data/session', () => ({ useSession: () => ({ api: mockApi, saved: mockSaved, setMode: jest.fn() }) }));
jest.mock('@/data/support', () => ({ useSupported: (_what: string, enabled = true) => enabled, useSupportState: () => 'yes' }));
jest.mock('@/data/live', () => ({ useLive: () => ({ online: true }), useSubscribe: () => undefined, useLiveEvent: () => undefined }));
jest.mock('@/data/alerts', () => ({ useReadyAlerts: jest.fn(), useCallAlerts: jest.fn(), useSeatedAlerts: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }), useFocusEffect: jest.fn() }));

const open = async (camera: Record<string, string>, { plain = true, busy = [] as string[] } = {}) => {
  Object.assign(mock, { camera, busy });
  await SecureStore.setItemAsync('aethera-pos.plain', plain ? '1' : '0');
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false }, mutations: { gcTime: Infinity } } });
  const screen = await render(
    <PlainProvider>
      <I18nProvider>
        <QueryClientProvider client={client}>
          <WaiterHomeScreen />
        </QueryClientProvider>
      </I18nProvider>
    </PlainProvider>,
  );
  await waitFor(() => expect(screen.getByText('2-zal')).toBeTruthy());
  return screen;
};
/** Section titles and table names from top to bottom. */
const page = (screen: Awaited<ReturnType<typeof open>>) =>
  screen.getAllByText(/^(\d-zal|Stol \d+|Mehmon kutmoqda)$/).map((node) => String(node.props.children));
const HALL = ['1-zal', 'Stol 11', 'Stol 12', 'Stol 13', '2-zal', 'Stol 21', 'Stol 22'];

describe('while guests wait', () => {
  it.each([true, false])('their tables come first, the late one on top, and keep their place in the hall (simple mode: %s)', async (plain) => {
    const screen = await open({ 'Stol 12': 'kutmoqda', 'Stol 21': 'kechikdi' }, { plain });
    expect(page(screen)).toEqual([
      WAITING, 'Stol 21', WAITING, 'Stol 12', WAITING, // the section's title, then each tile with its label
      '1-zal', 'Stol 11', 'Stol 12', WAITING, 'Stol 13', '2-zal', 'Stol 21', WAITING, 'Stol 22',
    ]);
  });

  it('a tap there asks how many guests and offers «Stolni ochish», as on the tableʼs own tile', async () => {
    const screen = await open({ 'Stol 12': 'kutmoqda' });
    await fireEvent.press(screen.getAllByLabelText(`Stol 12 ${WAITING}`)[0]!);
    expect(await screen.findByText(uz['waiter.open'])).toBeTruthy();
    expect(screen.getByText(uz['waiter.guests'])).toBeTruthy();
  });
});

describe('no section', () => {
  it('when nobody waits: no camera (Namuna), staff at a table, a word the phone does not know', async () => {
    const none = await open({}, { plain: false });
    expect(page(none)).toEqual(HALL);
    await none.unmount();
    expect(page(await open({ 'Stol 11': 'xodim', 'Stol 22': 'tozalash' }))).toEqual(HALL);
  });

  it('once a waiter opened the table', async () => {
    expect(page(await open({ 'Stol 12': 'kechikdi' }, { busy: ['Stol 12'] }))).toEqual(HALL);
  });
});

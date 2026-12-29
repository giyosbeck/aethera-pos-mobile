import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import type { EffectCallback, ReactElement } from 'react';

import { I18nProvider } from '@/i18n';
import { uz } from '@/i18n/dictionary';

import MenuScreen from './menu';
import OrderScreen from './order';
import WaiterHomeScreen from './waiter-home';

/**
 * Taking an order at Namuna, as the owner went through it on his phone (screen recording, 2026-12-29): the mic is one
 * big button over the menu, a dish asks only its portion and count, and a table's number always says which hall it is in.
 */
const dish = (id: string, name: string, stopped = false) => ({
  id, name_uz: name, name_ru: '', station: 'oshxona', target_min: 10, active: !stopped, stopped, portions: [{ id: `${id}-p`, label: '1', price: 30_000 }],
});
const SOMSA = {
  ...dish('somsa', 'Somsa'),
  portions: [
    { id: 's1', label: 'mol goʻsht', price: 45_000 },
    { id: 's2', label: 'mol, qoʻy va qazi goʻshti, pomidor qalampiri bilan', price: 80_000 },
  ],
};
const order = (id: string, tableId: string, tableName: string, total: number) => ({
  id, table_id: tableId, table_name: tableName, waiter_id: 'w1', waiter_name: 'Sardor', status: 'open', guests: 2, opened_at: '', closed_at: null,
  subtotal: total, discount: 0, service_pct: 0, service: 0, total, items: [],
});
const table = (id: string, name: string, bill: ReturnType<typeof order> | null = null) => ({ id, name, seats: 4, open_order: bill, reservation: null });

const inHall2 = order('o1', 'b2', '2', 90_000);
const onSori = order('o2', 'c2', '2', 0);
const alone = order('o3', 'c9', '9', 45_000);
const mockApi = {
  health: async () => ({ ok: true, version: '0.1.22', restaurant: 'R', server_time: '' }),
  tables: async () => ({
    zones: [
      { id: 'z2', name: '2-zal', sort: 1, tables: [table('b1', '1'), table('b2', '2', inHall2)] },
      { id: 'z3', name: 'Soʻrilar', sort: 2, tables: [table('c2', '2', onSori), table('c9', '9', alone)] },
    ],
  }),
  myOrders: async () => ({ orders: [inHall2, onSori, alone] }),
  openCalls: async () => ({
    calls: [{ id: 'k', table_id: 'c2', table_name: '2', zone_name: 'Soʻrilar', kind: 'bill', status: 'open', at: '', last_ring_at: '', rings: 1, waiter_id: 'w1', waiter_name: 'Sardor', done_at: null, done_by_name: null }],
  }),
  order: async () => onSori,
  menu: async () => ({
    version: 1,
    categories: [{ id: 'c', name_uz: 'Taomlar', name_ru: '', sort: 1, items: [dish('qazi', 'Qazi', true), dish('osh', 'Osh'), dish('manti', 'Manti'), SOMSA] }],
  }),
};
const mockSaved = { staff: { id: 'w1', name: 'Sardor', role: 'waiter' }, mode: 'waiter', server: { host: 'h', port: 1 }, demo: false, remote: null, menu: false };
let mockEngine: object | null = {};
jest.mock('@/data/voice/engine', () => ({ VOICE_LANG: 'uz-Latn', LOW_CPU: true, speechEngine: () => mockEngine, micAllowed: () => new Promise(() => undefined) }));
jest.mock('@/data/session', () => ({ useSession: () => ({ api: mockApi, saved: mockSaved, setMode: jest.fn() }) }));
jest.mock('@/data/support', () => ({ useSupported: () => false, useSupportState: () => 'no' }));
jest.mock('@/data/live', () => ({ useLive: () => ({ online: true }), useSubscribe: () => undefined, useLiveEvent: () => undefined }));
jest.mock('@/data/alerts', () => ({ useReadyAlerts: jest.fn(), useCallAlerts: jest.fn(), useSeatedAlerts: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), dismissTo: jest.fn() }),
  useLocalSearchParams: () => ({ id: 'o2' }),
  useFocusEffect: (effect: EffectCallback) => jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]),
}));

const open = (ui: ReactElement) =>
  render(
    <I18nProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>{ui}</QueryClientProvider>
    </I18nProvider>,
  );
beforeEach(() => {
  mockEngine = {};
});

describe('the menu', () => {
  it('one tap on the mic starts listening', async () => {
    const screen = await open(<MenuScreen />);
    await waitFor(() => expect(screen.getByLabelText(uz['voice.title'])).toBeTruthy());
    await fireEvent.press(screen.getByLabelText(uz['voice.title']));
    expect(screen.getByText(uz['voice.starting'])).toBeTruthy();
    expect(screen.queryByText(uz['voice.speak'])).toBeNull();
  });

  it('has no mic where the phone cannot listen: it would open a sheet with nothing to do in it', async () => {
    mockEngine = null;
    const screen = await open(<MenuScreen />);
    await waitFor(() => expect(screen.getByText('Osh')).toBeTruthy());
    expect(screen.queryByLabelText(uz['voice.title'])).toBeNull();
  });

  it('puts sold-out dishes after everything that can be ordered', async () => {
    const screen = await open(<MenuScreen />);
    await waitFor(() => expect(screen.getByText('Osh')).toBeTruthy());
    expect(screen.getAllByText(/^(Qazi|Osh|Manti|Somsa)$/).map((node) => node.props.children)).toEqual(['Osh', 'Manti', 'Somsa', 'Qazi']);
  });

  it('asks nothing to type for a dish: the search stays the only field', async () => {
    const screen = await open(<MenuScreen />);
    await waitFor(() => expect(screen.getByLabelText('Osh')).toBeTruthy());
    await fireEvent.press(screen.getByLabelText('Osh'));
    expect(screen.getByLabelText(uz['menu.qty'])).toBeTruthy();
    expect(JSON.stringify(screen.toJSON()).match(/"placeholder"/g)).toHaveLength(1);
  });
});

describe('which table', () => {
  it('two halls with a «2» each: both orders say their hall, a number only one hall has does not', async () => {
    const screen = await open(<WaiterHomeScreen />);
    await fireEvent.press(screen.getByText(uz['waiter.myOrders']));
    await waitFor(() => expect(screen.getByLabelText('2-stol · 2-zal')).toBeTruthy());
    expect(screen.getByLabelText('2-stol · Soʻrilar')).toBeTruthy();
    expect(screen.getByLabelText('9-stol')).toBeTruthy();
  });

  it('a guest who calls is found: the banner says the hall too', async () => {
    const screen = await open(<WaiterHomeScreen />);
    await waitFor(() => expect(screen.getByText(/^Soʻrilar, 2-stol: /)).toBeTruthy());
  });

  it('the hall stays in sight inside the order', async () => {
    const screen = await open(<OrderScreen />);
    await waitFor(() => expect(screen.getByText(/^Soʻrilar · /)).toBeTruthy());
  });

  it('a table opened but without a dish says so, not «0 soʻm» (as the kassa does)', async () => {
    const screen = await open(<WaiterHomeScreen />);
    await waitFor(() => expect(screen.getByText(uz['waiter.noDishes'])).toBeTruthy());
    expect(screen.queryByText(/^0\s/)).toBeNull();
  });
});

it('a portion with a long name is written out to its price (Jizzax somsa: «… pomidor qalampiri bilan · 80 000 soʻm»)', async () => {
  const screen = await open(<MenuScreen />);
  await waitFor(() => expect(screen.getByLabelText('Somsa')).toBeTruthy());
  await fireEvent.press(screen.getByLabelText('Somsa'));
  expect(screen.getByText(/pomidor qalampiri bilan · 80\s000/).props.numberOfLines).toBeUndefined();
});

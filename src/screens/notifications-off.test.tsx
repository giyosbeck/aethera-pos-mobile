import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import type { ReactElement } from 'react';
import { AppState, Linking, Platform, type AppStateStatus } from 'react-native';

import type { Api } from '@/data/api';
import { usePush } from '@/data/push';
import { I18nProvider } from '@/i18n';
import { uz } from '@/i18n/dictionary';
import { PlainProvider } from '@/theme/plain';

import ControlScreen from './control';
import ModeScreen from './mode';
import WaiterHomeScreen from './waiter-home';

/**
 * Notifications refused on the phone (found on Android 16, 2026-12-26): the home page looked normal and the waiter never
 * heard of a single guest. The page says so and leads out of it; the phone is registered the moment he comes back.
 */
const OFF = 'Bildirishnoma oʻchiq. Mehmon kelsa, sizga xabar kelmaydi.';
const ON = 'Yoqish';

const mock = { granted: false, canAskAgain: false, push: 1 as number | undefined, down: false, sent: jest.fn() };
const mockSaved = {
  staff: { id: 'w1', name: 'Sardor', role: 'waiter' }, mode: 'waiter' as string | null, server: { host: 'h', port: 1 },
  staffToken: 's1', deviceToken: 'd', demo: false, remote: null as object | null, menu: false,
};
const mockApi: Record<string, unknown> = {
  health: async () => {
    if (mock.down) throw new Error('x');
    return { ok: true, version: '0.1.21', restaurant: 'R', server_time: '', ...(mock.push ? { push: mock.push } : {}) };
  },
  pushToken: async (token: string, lang: string) => mock.sent(token, lang),
  tables: async () => ({ zones: [{ id: 'z', name: 'Zal', sort: 1, tables: [{ id: 't1', name: 'Stol 5', seats: 4, open_order: null, reservation: null }] }] }),
  myOrders: async () => ({ orders: [] }),
  openCalls: async () => ({ calls: [] }),
  alerts: async () => ({ alerts: [], reports: [], unacked: 0 }),
  report: async () => { throw new Error('x'); },
  menu: async () => ({ version: 1, categories: [] }),
};
jest.mock('expo-notifications', () => ({
  getPermissionsAsync: jest.fn(async () => ({ granted: mock.granted, canAskAgain: mock.canAskAgain })),
  requestPermissionsAsync: jest.fn(async () => {
    mock.granted = true;
    return { granted: true };
  }),
  setNotificationChannelAsync: jest.fn(async () => null),
  getExpoPushTokenAsync: jest.fn(async () => ({ type: 'expo', data: 'ExponentPushToken[abc]' })),
  dismissAllNotificationsAsync: jest.fn(async () => undefined),
  AndroidImportance: { MAX: 5 },
}));
jest.mock('expo-application', () => ({ nativeApplicationVersion: '1.0.5', applicationId: 'uz.aethera.pos' }));
jest.mock('@/data/session', () => ({ useSession: () => ({ api: mockApi, saved: mockSaved, setMode: jest.fn(), logout: jest.fn(), goHome: jest.fn() }) }));
jest.mock('@/data/support', () => ({ useSupported: (_what: string, enabled = true) => enabled, useSupportState: () => 'yes' }));
jest.mock('@/data/live', () => ({ useLive: () => ({ online: true }), useSubscribe: () => undefined, useLiveEvent: () => undefined }));
jest.mock('@/data/alerts', () => ({ useReadyAlerts: jest.fn(), useCallAlerts: jest.fn(), useSeatedAlerts: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }), useLocalSearchParams: () => ({}), useFocusEffect: jest.fn() }));

let toFront: () => Promise<void>;
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 30)));

/** What the app shell does beside every page. */
function Push() {
  usePush(true, mockApi as unknown as Api, 's1', 'uz');
  return null;
}

const open = async (ui: ReactElement, { role = 'waiter', plain = true } = {}) => {
  await SecureStore.setItemAsync('aethera-pos.plain', plain ? '1' : '0');
  mockSaved.staff = { ...mockSaved.staff, role };
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false }, mutations: { gcTime: Infinity } } });
  const screen = await render(
    <PlainProvider>
      <I18nProvider>
        <QueryClientProvider client={client}>
          <Push />
          {ui}
        </QueryClientProvider>
      </I18nProvider>
    </PlainProvider>,
  );
  await settle();
  return screen;
};

beforeEach(() => {
  Object.assign(mock, { granted: false, canAskAgain: false, push: 1, down: false, sent: jest.fn(async () => ({ ok: true })) });
  Object.assign(mockSaved, { demo: false, menu: false, remote: null });
  jest.clearAllMocks();
  const listeners = new Set<(s: AppStateStatus) => void>();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_t, listener) => {
    listeners.add(listener as (s: AppStateStatus) => void);
    return { remove: () => listeners.delete(listener as (s: AppStateStatus) => void) } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
  toFront = async () => {
    listeners.forEach((l) => l('active'));
    await settle();
  };
});
afterEach(() => jest.restoreAllMocks());

describe('refused: the page of everybody a push is meant for says so', () => {
  it.each([true, false])('the waiterʼs tables (simple mode: %s)', async (plain) => {
    const screen = await open(<WaiterHomeScreen />, { plain });
    expect(screen.getByText(OFF)).toBeTruthy();
    expect(screen.getByText('Stol 5')).toBeTruthy();
  });

  it.each(['manager', 'admin'])('«Nazorat» and the home page of role %s', async (role) => {
    const control = await open(<ControlScreen />, { role });
    expect(control.getByText(OFF)).toBeTruthy();
    await control.unmount();
    const home = await open(<ModeScreen />, { role });
    expect(home.getByText(OFF)).toBeTruthy();
  });
});

describe('nothing is said', () => {
  it('where notifications are allowed', async () => {
    mock.granted = true;
    const screen = await open(<WaiterHomeScreen />);
    expect(screen.getByText('Stol 5')).toBeTruthy();
    expect(screen.queryByText(OFF)).toBeNull();
  });

  it('while the phone has not answered, or cannot', async () => {
    jest.mocked(Notifications.getPermissionsAsync).mockReturnValueOnce(new Promise(() => undefined)).mockReturnValueOnce(new Promise(() => undefined));
    const waiting = await open(<WaiterHomeScreen />);
    expect(waiting.queryByText(OFF)).toBeNull();
    await waiting.unmount();
    jest.mocked(Notifications.getPermissionsAsync).mockRejectedValueOnce(new Error('x')).mockRejectedValueOnce(new Error('x'));
    const failed = await open(<WaiterHomeScreen />);
    expect(failed.queryByText(OFF)).toBeNull();
  });

  it.each([
    ['the demo', { demo: true }],
    ['the menu tablet', { menu: true }],
    ['a person signed in through the cloud, whom the kassa never pushes', { remote: { restaurantId: 'r', user: { role: 'admin' } } }],
  ])('in %s', async (_what, saved) => {
    Object.assign(mockSaved, saved);
    const screen = await open(<WaiterHomeScreen />, { role: 'admin' });
    expect(screen.queryByText(OFF)).toBeNull();
  });

  it.each([['an older kassa without push', { push: undefined }], ['a kassa that has not answered', { down: true }]])('for %s', async (_what, server) => {
    Object.assign(mock, server);
    const screen = await open(<WaiterHomeScreen />);
    expect(screen.queryByText(OFF)).toBeNull();
  });

  it.each(['cook', 'cashier'])('to role %s: it gets no push', async (role) => {
    const screen = await open(<ModeScreen />, { role });
    expect(screen.queryByText(OFF)).toBeNull();
  });
});

it('back from the phoneʼs settings with it switched on: the banner goes and the token is sent, no new sign-in', async () => {
  const screen = await open(<WaiterHomeScreen />);
  expect(screen.getByText(OFF)).toBeTruthy();
  expect(mock.sent).not.toHaveBeenCalled();
  await toFront(); // he looked and changed nothing
  expect(screen.getByText(OFF)).toBeTruthy();
  mock.granted = true;
  await toFront();
  expect(screen.queryByText(OFF)).toBeNull();
  expect(mock.sent.mock.calls).toEqual([['ExponentPushToken[abc]', 'uz']]);
});

describe('«Yoqish»', () => {
  const press = async () => {
    const screen = await open(<WaiterHomeScreen />);
    await fireEvent.press(screen.getByText(ON));
    await settle();
    return screen;
  };

  it('asks with the phoneʼs own question while it may', async () => {
    mock.canAskAgain = true;
    const settings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
    const screen = await press();
    expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(settings).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText(OFF)).toBeNull());
  });

  it('refused for good: the settings page of the app', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const settings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
    const screen = await press();
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(settings).toHaveBeenCalledTimes(1);
    expect(screen.getByText(OFF)).toBeTruthy();
  });

  it('on Android straight to the page with the one switch, or to the appʼs page where that is missing', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const settings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
    const intent = jest.spyOn(Linking, 'sendIntent').mockResolvedValue();
    const screen = await press();
    expect(intent).toHaveBeenCalledWith('android.settings.APP_NOTIFICATION_SETTINGS', [{ key: 'android.provider.extra.APP_PACKAGE', value: 'uz.aethera.pos' }]);
    expect(settings).not.toHaveBeenCalled();
    intent.mockRejectedValueOnce(new Error('Could not launch Intent'));
    await fireEvent.press(screen.getByText(ON));
    await settle();
    expect(settings).toHaveBeenCalledTimes(1);
  });
});

it('has its words in the dictionary', () => {
  expect(uz['push.off']).toBe(OFF);
  expect(uz['push.turnOn']).toBe(ON);
});

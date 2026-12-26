import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render } from '@testing-library/react-native';
import * as Application from 'expo-application';
import * as Notifications from 'expo-notifications';
import { Platform, Vibration } from 'react-native';

import { useCallAlerts, useCameraAlarms, useManagerCalls, useReadyAlerts, useSeatedAlerts, useWaiterSeated, useWaiterUnattended } from './alerts';
import { keys } from './api';
import type { ChangeEvent, Health } from './contract';
import { usePush } from './push';

/**
 * Every alert the feed rings for goes through one place, so a push that already rang for the same event keeps the phone
 * quiet — and an app without push, or one that gets no token, rings exactly as it did. The tray here is what the phone shows now.
 */
let mockListeners: ((events: ChangeEvent[]) => void)[] = [];
jest.mock('./live', () => ({ useLiveEvents: (handler: (events: ChangeEvent[]) => void) => void mockListeners.push(handler) }));
const mockApi = { openCalls: jest.fn(), alerts: jest.fn() };
jest.mock('./session', () => ({ useSession: () => ({ api: mockApi }) }));
jest.mock('expo-audio', () => ({ useAudioPlayer: () => ({}) }));
jest.mock('expo-application', () => ({ nativeApplicationVersion: '1.0.5' }));
jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(async () => ({ granted: true })),
  getPresentedNotificationsAsync: jest.fn(async () => []),
  scheduleNotificationAsync: jest.fn(async () => 'id'),
  getExpoPushTokenAsync: jest.fn(),
  AndroidImportance: { MAX: 5 },
}));

const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } }); // no timer left behind
const now = new Date().toISOString();
let seq = 0;
const event = (type: string, data: unknown) => ({ seq: (seq += 1), type, at: now, data }) as ChangeEvent;
const call = (id: string, over: object = {}) => ({ id, table_name: '7', kind: 'waiter', status: 'open', rings: 1, waiter_id: null, ...over });
/** One event per kind of alert, all different ids per test run (what rang is remembered for the whole app run). */
const everything = (n: string) => [
  event('item.status', { id: `i${n}`, order_id: 'o1', status: 'ready', table_name: '5' }),
  event('call.created', call(`c${n}`)),
  event('call.created', call(`m${n}`, { to_managers: true })),
  event('reservation.seated', { reservation: { id: `r${n}` }, order_id: 'o9', notify: 'me', by_id: 'other', table_name: '5' }),
  event('alert.created', { id: `a${n}`, kind: 'camera_offline', level: 'warn' }),
  event('alert.created', { id: `u${n}`, kind: 'table_unattended', level: 'info', to_waiters: true, table: '9' }),
  event('alert.created', { id: `s${n}`, kind: 'table_seated', level: 'info', to_waiters: true, table: '9' }),
];
const keysOf = (n: string) => [`ready:i${n}`, `call:c${n}:1`, `call:m${n}:1`, `bron:r${n}:o9`, `alert:a${n}`, `alert:u${n}`, `alert:s${n}`];

const pushApi = { health: jest.fn(async () => ({ push: 1 }) as Health), pushToken: jest.fn(async () => ({ ok: true })) };
function Probe() {
  const text = () => ({ title: 't', body: 'b' });
  usePush(true, pushApi, 's1', 'uz');
  useReadyAlerts(text);
  useCallAlerts('me', text);
  useManagerCalls(true, text);
  useSeatedAlerts('me', text);
  useCameraAlarms(true, 'f');
  useWaiterUnattended(true, text);
  useWaiterSeated(true, text);
  return null;
}

async function feed(events: ChangeEvent[]) {
  mockListeners = [];
  client.setQueryData(keys.myOrders, { orders: [{ id: 'o1' }] });
  mockApi.openCalls.mockResolvedValue({ calls: events.filter((e) => e.type === 'call.created').map((e) => e.data) });
  mockApi.alerts.mockResolvedValue({ alerts: [] });
  await render(
    <QueryClientProvider client={client}>
      <Probe />
    </QueryClientProvider>,
  );
  await act(async () => {
    mockListeners.forEach((listener) => listener(events));
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  });
}
const schedule = jest.mocked(Notifications.scheduleNotificationAsync);
const rang = () => schedule.mock.calls.map(([request]) => request.identifier).sort();
const show = (list: string[]) => jest.mocked(Notifications.getPresentedNotificationsAsync).mockResolvedValue(list.map((key) => ({ request: { identifier: 'x', content: { data: { key } } } })) as never);

beforeEach(() => {
  Object.assign(Application, { nativeApplicationVersion: '1.0.5' });
  schedule.mockClear();
  show([]);
  jest.mocked(Vibration.vibrate).mockClear(); // React Native's jest setup already mocks it
  jest.mocked(Notifications.getExpoPushTokenAsync).mockReset().mockResolvedValue({ type: 'expo', data: 'ExponentPushToken[abc]' });
  pushApi.pushToken.mockClear();
});
afterEach(() => jest.restoreAllMocks());

it('rings once for each of the seven alerts, under the key the kassa pushes it with', async () => {
  await feed(everything('1'));
  expect(rang()).toEqual(keysOf('1').sort());
});

it('is quiet for all seven when their pushes are still on the screen: no banner and no vibration', async () => {
  show(keysOf('2'));
  await feed(everything('2'));
  expect(schedule).not.toHaveBeenCalled();
  expect(Vibration.vibrate).not.toHaveBeenCalled();
});

it('an APK without push gets the very same request as before: no identifier', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  Object.assign(Application, { nativeApplicationVersion: '1.0.4' });
  show(keysOf('3'));
  await feed(everything('3'));
  expect(schedule).toHaveBeenCalledTimes(7);
  expect(schedule.mock.calls.every(([request]) => !('identifier' in request))).toBe(true);
  expect(Vibration.vibrate).toHaveBeenCalled();
});

/** The iPhone build in the App Store (1.0.3) gets push by OTA. If Apple or Expo gives it no token, nobody may notice. */
it.each([
  ['fails', () => Promise.reject(new Error('no valid aps-environment entitlement string found for application'))],
  ['never answers', () => new Promise<never>(() => undefined)],
])('an iPhone 1.0.3 whose token call %s rings for all seven, once, as today', async (how, token) => {
  Object.assign(Application, { nativeApplicationVersion: '1.0.3' });
  jest.mocked(Notifications.getExpoPushTokenAsync).mockImplementation(token);
  await feed(everything(how));
  expect(Notifications.getExpoPushTokenAsync).toHaveBeenCalledTimes(1);
  expect(pushApi.pushToken).not.toHaveBeenCalled();
  expect(rang()).toEqual(keysOf(how).sort());
  expect(schedule.mock.calls.every(([{ content, trigger }]) => content.sound === 'default' && trigger === null)).toBe(true);
  expect(Vibration.vibrate).toHaveBeenCalled();
});

/** Seen 2026-12-26: a manager's heads-up read «nvr1-ch17 · 6:48 kutmoqda». In plain mode it says what the push says. */
it.each([
  ['plain mode: the app’s own words', 'Kamera ogohlantirishi', 'Kamera ogohlantirishi'],
  ['other restaurants: the camera’s text, as before', undefined, 'nvr1-ch17 · 6:48 kutmoqda'],
])('a camera heads-up in %s', async (_, body, expected) => {
  const Alarms = () => {
    useCameraAlarms(true, 'f', body);
    return null;
  };
  const id = `cam-${expected}`;
  mockListeners = [];
  await render(<Alarms />);
  mockApi.alerts.mockResolvedValue({ alerts: [{ id, at: new Date().toISOString(), title: 'Stol 9: ofitsiant kelmadi', text: 'nvr1-ch17 · 6:48 kutmoqda', table: 'Stol 9', acked_at: null }] });
  await act(async () => {
    mockListeners.forEach((listener) => listener([event('alert.created', { id, kind: 'table_unattended', level: 'warn' })]));
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  });
  expect(schedule.mock.calls.map(([request]) => [request.content.title, request.content.body])).toEqual([['Stol 9: ofitsiant kelmadi', expected]]);
});

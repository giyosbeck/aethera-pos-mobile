import { act, render } from '@testing-library/react-native';
import * as Application from 'expo-application';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { AppState, Platform, type AppStateStatus } from 'react-native';

import type { Health } from './contract';
import { DROP_KEY, TOKEN_TIMEOUT_MS, dropPush, usePush } from './push';

/**
 * Push, goal 1 (PM 2026-12-21): after sign-in the phone gives the kassa its Expo token for that person. It must never
 * be in anyone's way: no Firebase in the APK (1.0.3, 1.0.4), no internet, an older kassa or a refused permission all
 * end in silence, and the next return to the app tries again.
 */
jest.mock('expo-application', () => ({ nativeApplicationVersion: '1.0.5' }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: { eas: { projectId: 'p-1' } } } } }));
jest.mock('expo-notifications', () => ({
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn(),
  setAutoServerRegistrationEnabledAsync: jest.fn(async () => undefined),
  unregisterForNotificationsAsync: jest.fn(async () => undefined),
  dismissAllNotificationsAsync: jest.fn(async () => undefined),
}));

const TOKEN = 'ExponentPushToken[abc]';
const health = (push?: number) => ({ ok: true, version: '0.1.21', restaurant: 'R', server_time: '', ...(push ? { push } : {}) }) as Health;
const fakeApi = (push: number | undefined = 1) => ({ health: jest.fn(async () => health(push)), pushToken: jest.fn(async () => ({ ok: true })) });
type FakeApi = ReturnType<typeof fakeApi>;

function Probe({ want = true, api, session = 's1', lang = 'uz' }: { want?: boolean; api: FakeApi; session?: string | null; lang?: 'uz' | 'ru' }) {
  usePush(want, api, session, lang);
  return null;
}

let toFront: () => Promise<void>;
let errors: jest.SpyInstance;
const settle = () => act(async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); });

beforeEach(async () => {
  Object.assign(Application, { nativeApplicationVersion: '1.0.5' });
  await SecureStore.deleteItemAsync(DROP_KEY);
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ granted: true } as never);
  jest.mocked(Notifications.getExpoPushTokenAsync).mockReset().mockResolvedValue({ type: 'expo', data: TOKEN });
  jest.mocked(Notifications.setAutoServerRegistrationEnabledAsync).mockClear();
  jest.mocked(Notifications.dismissAllNotificationsAsync).mockReset().mockResolvedValue(undefined);
  jest.mocked(Notifications.unregisterForNotificationsAsync).mockReset().mockResolvedValue(undefined);
  const listeners = new Set<(s: AppStateStatus) => void>();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_t, listener) => {
    listeners.add(listener as (s: AppStateStatus) => void);
    return { remove: () => listeners.delete(listener as (s: AppStateStatus) => void) } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
  toFront = async () => {
    listeners.forEach((l) => l('active'));
    await settle();
  };
  errors = jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  expect(errors).not.toHaveBeenCalled();
  jest.restoreAllMocks();
});

describe('registering after sign-in', () => {
  it("gives the kassa this phone's token and language, once per sign-in", async () => {
    const api = fakeApi();
    await render(<Probe api={api} />);
    await settle();
    expect(Notifications.getExpoPushTokenAsync).toHaveBeenCalledWith({ projectId: 'p-1' });
    expect(api.pushToken).toHaveBeenCalledWith(TOKEN, 'uz');
    await toFront();
    await toFront();
    expect(api.pushToken).toHaveBeenCalledTimes(1);
  });

  it.each([['ios', '1.0.3'], ['android', '1.0.5']] as const)('from the first app that can: %s %s', async (os, version) => {
    jest.replaceProperty(Platform, 'OS', os);
    Object.assign(Application, { nativeApplicationVersion: version });
    const api = fakeApi();
    await render(<Probe api={api} />);
    await settle();
    expect(api.pushToken).toHaveBeenCalledWith(TOKEN, 'uz');
  });

  it('again for the next person on this phone, and when the language changes', async () => {
    const api = fakeApi();
    const screen = await render(<Probe api={api} />);
    await settle();
    await screen.rerender(<Probe api={api} want={false} session={null} />);
    const next = fakeApi();
    await screen.rerender(<Probe api={next} session="s2" />);
    await settle();
    expect(next.pushToken).toHaveBeenCalledWith(TOKEN, 'uz');
    await screen.rerender(<Probe api={next} session="s2" lang="ru" />);
    await settle();
    expect(next.pushToken).toHaveBeenLastCalledWith(TOKEN, 'ru');
    const third = fakeApi();
    await screen.rerender(<Probe api={third} session="s3" lang="ru" />); // signed in over the last one, no sign-out between
    await settle();
    expect(third.pushToken).toHaveBeenCalledTimes(1);
    expect(api.pushToken).toHaveBeenCalledTimes(1);
  });

  it('a Russian phone at app start: the stored language arrives a moment late, and only it is registered', async () => {
    const api = fakeApi();
    let answer: (h: Health) => void = () => undefined;
    api.health.mockReturnValueOnce(new Promise<Health>((resolve) => { answer = resolve; }));
    const screen = await render(<Probe api={api} />);
    await screen.rerender(<Probe api={api} lang="ru" />);
    await settle();
    answer(health(1)); // the first attempt goes on only now, after the right one is done
    await settle();
    expect(api.pushToken.mock.calls).toEqual([[TOKEN, 'ru']]);
  });

  it('a new api object for the same sign-in (a mode switch) does not register again', async () => {
    const [first, second] = [fakeApi(), fakeApi()];
    const screen = await render(<Probe api={first} />);
    await settle();
    await screen.rerender(<Probe api={second} />);
    await settle();
    expect(second.health).not.toHaveBeenCalled();
  });
});

describe('silent where push is not possible', () => {
  it.each(['1.0.3', '1.0.4', null])('an APK without Firebase (%s): no native call at all', async (version) => {
    jest.replaceProperty(Platform, 'OS', 'android');
    Object.assign(Application, { nativeApplicationVersion: version });
    const api = fakeApi();
    const screen = await render(<Probe api={api} />);
    await toFront();
    await dropPush();
    await screen.rerender(<Probe api={api} want={false} session={null} />);
    await settle();
    expect(Notifications.dismissAllNotificationsAsync).not.toHaveBeenCalled();
    expect(Notifications.setAutoServerRegistrationEnabledAsync).not.toHaveBeenCalled();
    expect(api.health).not.toHaveBeenCalled();
    expect(Notifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
    expect(Notifications.unregisterForNotificationsAsync).not.toHaveBeenCalled();
  });

  it('an older kassa (no health `push`): the token is not even asked for', async () => {
    const api = { ...fakeApi(), health: jest.fn(async () => health()) };
    await render(<Probe api={api} />);
    await settle();
    expect(Notifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
    expect(api.pushToken).not.toHaveBeenCalled();
  });

  it('someone the alerts are not for (cashier, demo, remote): nothing', async () => {
    const api = fakeApi();
    await render(<Probe api={api} want={false} />);
    await toFront();
    expect(api.health).not.toHaveBeenCalled();
  });

  it('notifications switched off: no token, and no question of our own (the alert screens ask)', async () => {
    jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ granted: false } as never);
    const api = fakeApi();
    await render(<Probe api={api} />);
    await settle();
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(Notifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
    jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ granted: true } as never);
    await toFront();
    expect(api.pushToken).toHaveBeenCalledTimes(1);
  });

  it('no Firebase config, no internet, a kassa that refuses: no error escapes, the next return tries again', async () => {
    const api = fakeApi();
    jest.mocked(Notifications.getExpoPushTokenAsync).mockRejectedValueOnce(new Error('Unable to get Firebase Messaging instance'));
    await render(<Probe api={api} />);
    await settle();
    expect(api.pushToken).not.toHaveBeenCalled();
    api.pushToken.mockRejectedValueOnce(new Error('403'));
    await toFront();
    await toFront();
    expect(api.pushToken).toHaveBeenCalledTimes(2);
    await toFront();
    expect(api.pushToken).toHaveBeenCalledTimes(2);
  });

  it('a token request that never answers does not block the later tries', async () => {
    jest.useFakeTimers();
    try {
      const api = fakeApi();
      jest.mocked(Notifications.getExpoPushTokenAsync).mockReturnValueOnce(new Promise(() => undefined));
      await render(<Probe api={api} />);
      await settle();
      await toFront();
      expect(Notifications.getExpoPushTokenAsync).toHaveBeenCalledTimes(1);
      await act(async () => jest.advanceTimersByTime(TOKEN_TIMEOUT_MS));
      await settle();
      await toFront();
      expect(api.pushToken).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });
});

/** As the CRM does it: whoever holds the phone next must not read, or open, the last person's alerts. */
describe("the last person's alerts on the screen", () => {
  const cleared = () => jest.mocked(Notifications.dismissAllNotificationsAsync).mock.calls.length;

  it('go when they sign out, lose their session, or someone signs in over them', async () => {
    const screen = await render(<Probe api={fakeApi()} />);
    await screen.rerender(<Probe api={fakeApi()} want={false} session={null} />);
    await settle();
    expect(cleared()).toBe(1);
    await screen.rerender(<Probe api={fakeApi()} session="s2" />);
    await settle();
    expect(cleared()).toBe(1);
    await screen.rerender(<Probe api={fakeApi()} session="s3" />);
    await settle();
    expect(cleared()).toBe(2);
  });

  it('stay when the app starts (the session is read a moment later), on a language or role screen change', async () => {
    const screen = await render(<Probe api={fakeApi()} want={false} session={null} />);
    await screen.rerender(<Probe api={fakeApi()} session="s1" />);
    await screen.rerender(<Probe api={fakeApi()} session="s1" lang="ru" />);
    await screen.rerender(<Probe api={fakeApi()} session="s1" lang="ru" want={false} />);
    await settle();
    expect(cleared()).toBe(0);
  });

  it('on an older APK nothing is touched, and a refusal is no error', async () => {
    jest.mocked(Notifications.dismissAllNotificationsAsync).mockRejectedValueOnce(new Error('no'));
    const screen = await render(<Probe api={fakeApi()} />);
    await screen.rerender(<Probe api={fakeApi()} session="s2" />);
    await settle();
    expect(cleared()).toBe(1);
    jest.replaceProperty(Platform, 'OS', 'android');
    Object.assign(Application, { nativeApplicationVersion: '1.0.4' });
    await screen.rerender(<Probe api={fakeApi()} session={null} />);
    await settle();
    expect(cleared()).toBe(1);
  });
});

describe('signing out where the kassa is out of reach', () => {
  it('cancels the token on the phone, and keeps it cancelled (Expo would register a new one by itself)', async () => {
    await dropPush();
    expect(Notifications.setAutoServerRegistrationEnabledAsync).toHaveBeenCalledWith(false);
    expect(Notifications.unregisterForNotificationsAsync).toHaveBeenCalled();
  });

  it('without internet: never fails the sign-out, and is finished on a later return to the app, once', async () => {
    const unregister = jest.mocked(Notifications.unregisterForNotificationsAsync);
    unregister.mockRejectedValueOnce(new Error('no internet')).mockRejectedValueOnce(new Error('no internet'));
    await expect(dropPush()).resolves.toBeUndefined();
    await render(<Probe api={fakeApi()} want={false} session={null} />); // the app started again, still no internet
    await settle();
    expect(unregister).toHaveBeenCalledTimes(2);
    await toFront();
    expect(unregister).toHaveBeenCalledTimes(3);
    await toFront();
    expect(unregister).toHaveBeenCalledTimes(3);
  });

  it('the screen behind the sign-out does not start a second one beside it', async () => {
    const screen = await render(<Probe api={fakeApi()} />);
    await settle();
    void dropPush();
    await screen.rerender(<Probe api={fakeApi()} want={false} session={null} />);
    await settle();
    expect(Notifications.unregisterForNotificationsAsync).toHaveBeenCalledTimes(1);
  });

  it('the next person signs in while it still runs: their registration waits, or it would be cancelled with it', async () => {
    let cancelled: () => void = () => undefined;
    jest.mocked(Notifications.unregisterForNotificationsAsync).mockReturnValueOnce(new Promise<void>((resolve) => { cancelled = resolve; }));
    void dropPush();
    const api = fakeApi();
    await render(<Probe api={api} session="s2" />);
    await settle();
    expect(Notifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
    cancelled();
    await settle();
    expect(api.pushToken).toHaveBeenCalledTimes(1);
  });

  it('the next person registered: nothing is left to finish, their own sign-out on the Wi-Fi cancels nothing', async () => {
    const unregister = jest.mocked(Notifications.unregisterForNotificationsAsync).mockRejectedValueOnce(new Error('no internet'));
    await dropPush();
    const api = fakeApi();
    const screen = await render(<Probe api={api} session="s2" />);
    await settle();
    expect(api.pushToken).toHaveBeenCalledTimes(1);
    await screen.rerender(<Probe api={api} want={false} session={null} />);
    await settle();
    expect(unregister).toHaveBeenCalledTimes(1);
  });
});

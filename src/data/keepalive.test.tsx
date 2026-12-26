import { render } from '@testing-library/react-native';
import { requireOptionalNativeModule } from 'expo';
import * as Notifications from 'expo-notifications';
import { AppState, type AppStateStatus } from 'react-native';

import { OFFLINE_SLEEP_MS, SETTLE_MS, keepaliveTask, useKeepalive, wantsKeepalive } from './keepalive';
import { EMPTY, type Saved } from './session-store';

/**
 * PM 2026-12-21 (owner's go-ahead): a waiter's phone in a pocket must still ring «taom tayyor», «ofitsiant kelmadi»,
 * NFC calls. Android pauses React Native's JS timers when the app leaves the screen, so the feed loop stopped and
 * nothing rang until the phone was opened again (e2e matrix D7). APK 1.0.4 runs a foreground service with one
 * never-ending headless task, which keeps the timers alive. These tests pin who gets it and that it never outlives
 * the person's session.
 */
jest.mock('expo', () => ({ requireOptionalNativeModule: jest.fn() }));
jest.mock('expo-notifications', () => ({ scheduleNotificationAsync: jest.fn(async () => 'id') }));

const lan: Saved = {
  ...EMPTY,
  server: { host: '192.168.1.10', port: 7070 },
  deviceToken: 'dev-1',
  staffToken: 'tok-1',
  staff: { id: 'stf-1', name: 'Vali', role: 'waiter' },
  mode: 'waiter',
};
const as = (role: NonNullable<Saved['staff']>['role']): Saved => ({ ...lan, staff: { id: 'stf-1', name: 'X', role } });

describe('who keeps the feed alive in the background', () => {
  it('the people the feed rings for, signed in on the restaurant kassa', () => {
    expect(['waiter', 'cook', 'manager', 'admin'].map((role) => wantsKeepalive(as(role as 'waiter')))).toEqual([true, true, true, true]);
  });

  it('nobody the feed does not ring for, and never without a live kassa session', () => {
    expect(wantsKeepalive(as('cashier'))).toBe(false);
    expect(wantsKeepalive({ ...lan, staffToken: null, staff: null, mode: null })).toBe(false);
    expect(wantsKeepalive({ ...lan, demo: true })).toBe(false);
    expect(wantsKeepalive({ ...lan, menu: true, staffToken: null, staff: null })).toBe(false);
    // Remote (pos-cloud): polling the cloud all shift long through a pocket would cost money and battery.
    expect(wantsKeepalive({ ...lan, server: null, deviceToken: null, staffToken: null, remote: { restaurantId: 'r1' } as Saved['remote'] })).toBe(false);
  });
});

type Native = { start: jest.Mock; stop: jest.Mock };
const texts = { title: 'Aethera POS ishlayapti', body: 'Ilovani yopmang', stopped: 'Kassa bilan aloqa yoʻq' };

function Probe({ want, online, body = texts.body }: { want: boolean; online: boolean; body?: string }) {
  useKeepalive(want, online, { ...texts, body });
  return null;
}

describe('the background service follows the session', () => {
  let native: Native;
  let onChange: ((state: AppStateStatus) => void) | null;
  beforeEach(() => {
    jest.useFakeTimers();
    native = { start: jest.fn(() => true), stop: jest.fn() };
    jest.mocked(requireOptionalNativeModule).mockReturnValue(native);
    onChange = null;
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      onChange = listener as (state: AppStateStatus) => void;
      return { remove: () => undefined } as ReturnType<typeof AppState.addEventListener>;
    });
    Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true });
  });
  afterEach(() => {
    jest.runOnlyPendingTimers(); // a stop still waiting belongs to this test, not to the next one
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('starts on sign-in and again each time the app comes to the front (Android refuses a start from the background)', async () => {
    await render(<Probe want online />);
    expect(native.start).toHaveBeenCalledWith(texts.title, texts.body, expect.any(Boolean));
    onChange?.('active');
    expect(native.start).toHaveBeenCalledTimes(2);
  });

  it('asks for a fresh headless task whenever this JS runtime holds none (first start, after an OTA reload)', async () => {
    const screen = await render(<Probe want online />);
    expect(native.start).toHaveBeenLastCalledWith(texts.title, texts.body, true);
    const task = keepaliveTask(); // the service started it in this runtime
    onChange?.('active');
    expect(native.start).toHaveBeenLastCalledWith(texts.title, texts.body, false);
    await screen.rerender(<Probe want={false} online />);
    jest.advanceTimersByTime(SETTLE_MS);
    await expect(task).resolves.toBeUndefined();
  });

  it('stops on sign-out (or a deleted person), and ends the headless task so JS timers pause again', async () => {
    const task = keepaliveTask();
    const screen = await render(<Probe want online />);
    jest.advanceTimersByTime(SETTLE_MS);
    await screen.rerender(<Probe want={false} online />);
    expect(native.stop).toHaveBeenCalled();
    await expect(task).resolves.toBeUndefined();
  });

  it('a second task replaces the first, so stopping never leaves one running', async () => {
    const first = keepaliveTask();
    const second = keepaliveTask();
    await expect(first).resolves.toBeUndefined();
    const screen = await render(<Probe want online />);
    await screen.rerender(<Probe want={false} online />);
    jest.advanceTimersByTime(SETTLE_MS);
    await expect(second).resolves.toBeUndefined();
  });

  // Seen 2026-12-26 on Android 16: the app died on 4 of 8 cold starts (ForegroundServiceDidNotStartInTimeException).
  // The language and the plain words are read from the phone after the first render; the new words stopped the service
  // and started it again within milliseconds, and Android kills an app that stops a service before it has come up.
  it('new words (language, plain mode) only refresh the notification: the service is never stopped for them', async () => {
    const screen = await render(<Probe want online />);
    await screen.rerender(<Probe want online body="Stol xabarlari keladi" />);
    jest.advanceTimersByTime(SETTLE_MS);
    expect(native.start).toHaveBeenLastCalledWith(texts.title, 'Stol xabarlari keladi', expect.any(Boolean));
    expect(native.stop).not.toHaveBeenCalled();
    onChange?.('active'); // and the next return to the app keeps them
    expect(native.start).toHaveBeenLastCalledWith(texts.title, 'Stol xabarlari keladi', expect.any(Boolean));
  });

  it('a sign-out right after the start waits until the service is up; ending its task would stop it too', async () => {
    const screen = await render(<Probe want online />);
    const ended = jest.fn();
    void keepaliveTask().then(ended);
    await screen.rerender(<Probe want={false} online />);
    await jest.advanceTimersByTimeAsync(SETTLE_MS - 1);
    expect(native.stop).not.toHaveBeenCalled();
    expect(ended).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(native.stop).toHaveBeenCalledTimes(1);
    expect(ended).toHaveBeenCalled();
  });

  it('the next person signing in meanwhile keeps the service: the waiting stop is forgotten', async () => {
    const screen = await render(<Probe want online />);
    await screen.rerender(<Probe want={false} online />);
    jest.advanceTimersByTime(SETTLE_MS / 2);
    await screen.rerender(<Probe want online />);
    jest.advanceTimersByTime(SETTLE_MS * 2);
    expect(native.stop).not.toHaveBeenCalled();
  });

  it('an APK without the module (1.0.3 and older, OTA JS) changes nothing and does not throw', async () => {
    jest.mocked(requireOptionalNativeModule).mockReturnValue(null);
    await expect(render(<Probe want online />)).resolves.toBeTruthy();
  });
});

describe('a phone that left the restaurant for the night', () => {
  let native: Native;
  beforeEach(() => {
    jest.useFakeTimers();
    native = { start: jest.fn(() => true), stop: jest.fn() };
    jest.mocked(requireOptionalNativeModule).mockReturnValue(native);
    jest.spyOn(AppState, 'addEventListener').mockImplementation(() => ({ remove: () => undefined }) as ReturnType<typeof AppState.addEventListener>);
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('stops after an hour without the kassa in the background, and says so quietly (a power cut is shorter)', async () => {
    Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true });
    const screen = await render(<Probe want online />);
    Object.defineProperty(AppState, 'currentState', { value: 'background', configurable: true });
    await screen.rerender(<Probe want online={false} />);
    jest.advanceTimersByTime(OFFLINE_SLEEP_MS - 60_000);
    expect(native.stop).not.toHaveBeenCalled();
    jest.advanceTimersByTime(60_000);
    expect(native.stop).toHaveBeenCalled();
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.objectContaining({ title: texts.stopped }), trigger: { channelId: 'keepalive' } }),
    );
  });

  it('counts the hour again each time the phone goes back into the pocket while the kassa is still away', async () => {
    let onChange = null as ((state: AppStateStatus) => void) | null;
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      onChange = listener as (state: AppStateStatus) => void;
      return { remove: () => undefined } as ReturnType<typeof AppState.addEventListener>;
    });
    Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true });
    await render(<Probe want online={false} />);
    jest.advanceTimersByTime(OFFLINE_SLEEP_MS + 60_000); // in front the whole time: nothing stops
    expect(native.stop).not.toHaveBeenCalled();
    Object.defineProperty(AppState, 'currentState', { value: 'background', configurable: true });
    onChange?.('background');
    jest.advanceTimersByTime(OFFLINE_SLEEP_MS);
    expect(native.stop).toHaveBeenCalled();
  });

  it('keeps it while the kassa answers again in time', async () => {
    Object.defineProperty(AppState, 'currentState', { value: 'background', configurable: true });
    const screen = await render(<Probe want online={false} />);
    jest.advanceTimersByTime(5 * 60_000);
    await screen.rerender(<Probe want online />);
    jest.advanceTimersByTime(60 * 60_000);
    expect(native.stop).not.toHaveBeenCalled();
  });
});

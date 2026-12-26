import { requireOptionalNativeModule } from 'expo';
import * as Notifications from 'expo-notifications';
import { useEffect, useRef } from 'react';
import { AppRegistry, AppState } from 'react-native';

import type { Role } from './contract';
import { isRemote } from './endpoint';
import type { Saved } from './session-store';

/**
 * Keeps the live feed ringing with the phone in a pocket (PM 2026-12-21, e2e matrix D7). Android pauses React
 * Native's JS timers as soon as the app leaves the screen, so the feed loop (`live.tsx`) stopped and «taom tayyor»,
 * «ofitsiant kelmadi», NFC calls and «mehmon oʻtirdi» rang only when the phone was opened again. React Native keeps
 * the timers running while a headless JS task is active: APK 1.0.4's `modules/keepalive` is a foreground service
 * (persistent low notification, partial wake lock) that runs one such task until the session ends.
 *
 * Older APKs have no module: everything here is then a no-op (this JS reaches them by OTA, runtime 1.0.3).
 */

type KeepaliveNative = {
  /**
   * Starts (or refreshes) the service; false when Android refused (e.g. asked from the background). `fresh`: this JS
   * runtime holds no task (first start, or a new runtime after an OTA reload while the service kept running), so the
   * service must start one here — the old runtime's task does not keep this runtime's timers alive.
   */
  start(title: string, text: string, fresh: boolean): boolean;
  stop(): void;
};

export const KEEPALIVE_TASK = 'AetheraKeepalive';

/**
 * Android kills the whole app when a foreground service is stopped before it has come up
 * (ForegroundServiceDidNotStartInTimeException, 4 of 8 cold starts on 2026-12-26), and `start()` returns long before
 * that — on a busy cheap phone by seconds. So a stop waits until this long after the last start.
 */
export const SETTLE_MS = 10_000;

/** The people the feed rings for. A cashier's phone gets no feed alerts; the kitchen tablet stays on its stand. */
const KEEPALIVE_ROLES: ReadonlySet<Role> = new Set<Role>(['waiter', 'cook', 'manager', 'admin']);

/**
 * A phone that has not reached its kassa for this long with the screen off has left the restaurant: stop for the night.
 * Longer than a power cut or a kassa restart, so the whole floor does not go silent after one.
 */
export const OFFLINE_SLEEP_MS = 60 * 60_000;
/** The service's own low-importance channel (made by modules/keepalive): the night-stop notice must not buzz. */
const KEEPALIVE_CHANNEL = 'keepalive';

const native = () => requireOptionalNativeModule<KeepaliveNative>('Keepalive');

/** Signed in on the restaurant's own kassa (never the cloud: polling it all shift long would cost money and battery). */
export function wantsKeepalive(saved: Saved): boolean {
  if (saved.demo || saved.menu || isRemote(saved)) return false;
  return Boolean(saved.staffToken) && saved.staff !== null && KEEPALIVE_ROLES.has(saved.staff.role);
}

/** Resolves the running task: React Native then stops counting it and pauses timers again in the background. */
let finishTask: (() => void) | null = null;

/** The headless task the service runs: it only waits. A second start ends the first, so at most one is ever open. */
export function keepaliveTask(): Promise<void> {
  finishTask?.();
  return new Promise<void>((resolve) => {
    finishTask = resolve;
  });
}

AppRegistry.registerHeadlessTask(KEEPALIVE_TASK, () => keepaliveTask);

let startedAt: number | null = null;
let stopping: ReturnType<typeof setTimeout> | null = null;

/** While running it only refreshes the notification. Wanted again: a stop still waiting is forgotten. */
function startKeepalive(engine: KeepaliveNative, title: string, body: string) {
  if (stopping) clearTimeout(stopping);
  stopping = null;
  startedAt = Date.now();
  engine.start(title, body, finishTask === null);
}

/** Ending the last task stops the service as well (React Native's `stopSelf`), so both wait for {@link SETTLE_MS}. */
function stopKeepalive(engine: KeepaliveNative | null) {
  const end = () => {
    stopping = null;
    startedAt = null;
    finishTask?.();
    finishTask = null;
    engine?.stop();
  };
  if (stopping) clearTimeout(stopping);
  const left = startedAt === null ? 0 : SETTLE_MS - (Date.now() - startedAt);
  if (left <= 0) end();
  else stopping = setTimeout(end, Math.min(left, SETTLE_MS)); // the phone's clock may have been set back
}

/**
 * Runs the service while `want` holds: started when the app is in front (Android refuses a foreground service started
 * from the background) and again on every return to it, so a cold start, a restart after the night stop or a refused
 * start all heal on the next open. Stops on sign-out / a deleted person, and after {@link OFFLINE_SLEEP_MS} without
 * the kassa while the screen is off (with a quiet notice: open the app to get alerts again).
 */
export function useKeepalive(want: boolean, online: boolean, text: { title: string; body: string; stopped: string }) {
  const { title, body, stopped } = text;
  const words = useRef({ title, body });

  // The language and the plain words come from the phone's memory after the first render: new words refresh the
  // notification, they never stop the service.
  useEffect(() => {
    words.current = { title, body };
    const engine = native();
    if (want && engine && AppState.currentState === 'active') startKeepalive(engine, title, body);
  }, [want, title, body]);

  useEffect(() => {
    const engine = native();
    if (!engine) return undefined;
    if (!want) {
      stopKeepalive(engine);
      return undefined;
    }
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') startKeepalive(engine, words.current.title, words.current.body);
    });
    return () => {
      appState.remove();
      stopKeepalive(engine);
    };
  }, [want]);

  // Counted again each time the phone goes back into the pocket while the kassa is still away.
  useEffect(() => {
    if (!want || online) return undefined;
    let night: ReturnType<typeof setTimeout> | null = null;
    const arm = () => {
      if (night) clearTimeout(night);
      night = setTimeout(() => {
        if (AppState.currentState === 'active') return;
        stopKeepalive(native());
        Notifications.scheduleNotificationAsync({ content: { title: stopped }, trigger: { channelId: KEEPALIVE_CHANNEL } }).catch(() => undefined);
      }, OFFLINE_SLEEP_MS);
    };
    arm();
    const appState = AppState.addEventListener('change', (state) => state !== 'active' && arm());
    return () => {
      if (night) clearTimeout(night);
      appState.remove();
    };
  }, [want, online, stopped]);
}

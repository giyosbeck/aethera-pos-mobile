import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import type { Api } from './api';
import { hasPush } from './rung';

/**
 * Push (owner 2026-12-21): a phone must ring with the app swiped away or an iPhone locked, where the live feed cannot
 * run. The signed-in phone gives the kassa its Expo token; the kassa decides who gets what and sends it (contract
 * «Push notifications»). Signing out, unpairing, a deleted person or a new role end or change it on the kassa.
 */
type PushApi = Pick<Api, 'health' | 'pushToken'>;

/** Firebase, then Expo, over a Wi-Fi that may have no internet: `fetch` alone could wait forever. */
export const TOKEN_TIMEOUT_MS = 20_000;
/** Set while a sign-out still has to cancel this phone's token (`dropPush`); outlives the app. */
export const DROP_KEY = 'aethera-pos.push-drop.v1';

function inTime<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), TOKEN_TIMEOUT_MS);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** Cancellings run one after another; a registration waits for them, or it would be cancelled too. Never rejects. */
let dropping: Promise<void> = Promise.resolve();

/** Expo's own re-registration goes first, or it would hand Expo the next token. Needs internet on Android. */
async function cancelToken(): Promise<void> {
  try {
    await Notifications.setAutoServerRegistrationEnabledAsync(false).catch(() => undefined);
    await inTime(Notifications.unregisterForNotificationsAsync());
    await SecureStore.deleteItemAsync(DROP_KEY);
  } catch {
    // No internet: `DROP_KEY` stays, and `finishDrop` tries again.
  }
}

/**
 * Signed out where the kassa could not be told: its session lives on (16 h at most), so the phone itself stops
 * receiving. Without internet that is finished on a later return to the app. The next sign-in registers anew.
 */
export async function dropPush(): Promise<void> {
  if (!hasPush()) return;
  dropping = dropping.then(async () => {
    await SecureStore.setItemAsync(DROP_KEY, '1').catch(() => undefined);
    await cancelToken();
  });
  await dropping;
}

async function finishDrop(): Promise<void> {
  dropping = dropping.then(async () => {
    const left = await SecureStore.getItemAsync(DROP_KEY).catch(() => null);
    if (left !== null) await cancelToken();
  });
  await dropping;
}

/** Throws where there is no push here and now: no Firebase in this build, no internet, a kassa that refuses. */
async function register(api: PushApi, lang: 'uz' | 'ru', wanted: () => boolean): Promise<boolean> {
  const { push } = await api.health();
  if (!push) return false;
  // Only looks: the screens that ring ask for the permission (`prepareNotifications`) and make the channel.
  const { granted } = await Notifications.getPermissionsAsync();
  if (!granted) return false;
  await dropping;
  const projectId = (Constants.expoConfig?.extra?.['eas'] as { projectId?: string } | undefined)?.projectId;
  const token = await inTime(Notifications.getExpoPushTokenAsync({ projectId }));
  // Another person or language since: theirs is on its way or done, and this one must not land on top of it.
  if (!wanted()) return false;
  await api.pushToken(token.data, lang);
  // The kassa took the token from whoever had it before: no sign-out is left to finish.
  await SecureStore.deleteItemAsync(DROP_KEY).catch(() => undefined);
  return true;
}

/**
 * Registers this phone once per sign-in (`session` = its staff token) and language, while `want` holds. What fails is
 * tried again on the next return to the app, without a word: the live feed rings as before meanwhile. With nobody to
 * ring for, it finishes a sign-out that had no internet.
 */
export function usePush(want: boolean, api: PushApi, session: string | null, lang: 'uz' | 'ru'): void {
  // Read when needed: the api object also changes on a mode switch, which is no reason to register again.
  const latest = useRef(api);
  useEffect(() => {
    latest.current = api;
  });
  // Whoever holds the phone next must not read or open the last person's alerts. Not at app start: the session is read a
  // moment after it, and what is on the screen says what already rang (`notRungYet`).
  const holder = useRef(session);
  useEffect(() => {
    const left = holder.current !== null && holder.current !== session;
    holder.current = session;
    if (left && hasPush()) Notifications.dismissAllNotificationsAsync().catch(() => undefined);
  }, [session]);
  useEffect(() => {
    if (!hasPush()) return undefined;
    let live = true;
    let state: 'idle' | 'busy' | 'done' = 'idle';
    const attempt = async () => {
      if (!want || session === null) return finishDrop();
      if (state !== 'idle') return;
      state = 'busy';
      state = (await register(latest.current, lang, () => live).catch(() => false)) ? 'done' : 'idle';
    };
    void attempt();
    const appState = AppState.addEventListener('change', (next) => next === 'active' && void attempt());
    return () => {
      live = false;
      appState.remove();
    };
  }, [want, session, lang]);
}

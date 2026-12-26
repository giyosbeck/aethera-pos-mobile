import * as Application from 'expo-application';
import * as Notifications from 'expo-notifications';
import { useSyncExternalStore } from 'react';
import { AppState, Linking, Platform } from 'react-native';

/**
 * The phone's permission to show notifications: asking for it, and knowing that it was refused. Refused, no push and no
 * notification of our own ever shows, and Android gives the answer «no» even before the first question, so the page
 * says «off» only when no question is on its way (PM 2026-12-26, Android 16).
 */
export const READY_CHANNEL = 'ready';
/** Long-short-long: felt through a pocket, unlike a tap's tick. */
export const READY_VIBRATION = [0, 500, 200, 500, 200, 500];

type Answer = 'unknown' | 'granted' | 'refused';
let answer: Answer = 'unknown';
let asking: Promise<void> | null = null;
const listeners = new Set<() => void>();

function tell(next: Answer): void {
  if (next === answer) return;
  answer = next;
  listeners.forEach((listener) => listener());
}

/** Reads the permission as it is now. A phone that cannot say stays «unknown». */
async function look(): Promise<void> {
  const next = await Notifications.getPermissionsAsync().then(
    ({ granted }): Answer => (granted ? 'granted' : 'refused'),
    (): Answer => 'unknown',
  );
  if (asking === null) tell(next);
}

async function ask(): Promise<void> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(READY_CHANNEL, {
      name: 'Tayyor taomlar / Готовые блюда',
      // eslint-disable-next-line import/namespace -- re-exported enum the import plugin cannot follow; tsc checks it
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: READY_VIBRATION,
      sound: 'default',
    });
  }
  const current = await Notifications.getPermissionsAsync();
  if (current.granted || !current.canAskAgain) return;
  tell('unknown');
  await Notifications.requestPermissionsAsync();
}

/**
 * Asks for the notification permission and makes the high-importance "ready" channel (heads-up on Android). One question
 * at a time: the app shell and the waiter's tables both ask after a sign-in, Android queued the two, and a second «no»
 * there is for good.
 */
export function prepareNotifications(): Promise<void> {
  asking ??= ask().finally(() => {
    asking = null;
    void look();
  });
  return asking;
}

/** «Yoqish»: the phone's own question while it may be asked, then the page of its settings where it is switched on. */
export async function turnOnNotifications(): Promise<void> {
  const { canAskAgain } = await Notifications.getPermissionsAsync();
  if (canAskAgain) return prepareNotifications();
  if (Platform.OS !== 'android' || !Application.applicationId) return Linking.openSettings();
  // The page with the one switch; the app's page, where it is two taps further, on a phone that has no such page.
  const app = [{ key: 'android.provider.extra.APP_PACKAGE', value: Application.applicationId }];
  return Linking.sendIntent('android.settings.APP_NOTIFICATION_SETTINGS', app).catch(() => Linking.openSettings());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const appState = AppState.addEventListener('change', (next) => next === 'active' && void look());
  void look();
  return () => {
    appState.remove();
    listeners.delete(listener);
    if (listeners.size === 0) answer = 'unknown';
  };
}

/** Refused for certain. Read again on every return to the app, so switching it on in the settings is enough. */
export const useNotificationsRefused = (): boolean => useSyncExternalStore(subscribe, () => answer) === 'refused';

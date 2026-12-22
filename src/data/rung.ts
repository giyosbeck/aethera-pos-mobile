import * as Application from 'expo-application';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { atLeast } from './semver';

/**
 * One event rings a phone once, whether the live feed or a push brings it (PM 2026-12-21). The kassa pushes only to
 * phones the feed did not reach; this covers what it cannot see: a push landing while the app is open, and a feed that
 * catches up after the push already rang. With the app in the background the system shows a push without asking us, so
 * the check then is what is on the screen. A push the person swiped away can ring again: better twice than never.
 */

/**
 * The first app with push inside. Older ones get this JS by OTA: for them nothing may change. Android needs Firebase in
 * the APK. The iPhone app had its half from the first store build: 1.0.3 (commit 0086ab4) was signed with
 * `aps-environment` and has the same expo-notifications.
 */
const PUSH_SINCE: Partial<Record<typeof Platform.OS, string>> = { ios: '1.0.3', android: '1.0.5' };

export function hasPush(): boolean {
  const [since, version] = [PUSH_SINCE[Platform.OS], Application.nativeApplicationVersion];
  return since !== undefined && version !== null && atLeast(version, since);
}

/** An event's name, the same the kassa puts in its push (`data.key`, contract «Push notifications»). */
export const eventKey = {
  ready: (itemId: string) => `ready:${itemId}`,
  call: (callId: string, rings: number) => `call:${callId}:${rings}`,
  alert: (alertId: string) => `alert:${alertId}`,
  bron: (reservationId: string, orderId: string) => `bron:${reservationId}:${orderId}`,
};

/** Events this phone rang for, by itself or by a push, for the whole app run. */
let rung: ReadonlySet<string> = new Set();
const remember = (keys: readonly string[]) => {
  rung = new Set([...rung, ...keys]);
};

function keyOf(data: unknown): string | null {
  const key = data && typeof data === 'object' ? (data as Record<string, unknown>)['key'] : null;
  return typeof key === 'string' && key !== '' ? key : null;
}

/** The person tapped it: it rang, though it is no longer on the screen. */
export function markRung(notification: Notifications.Notification): void {
  const key = keyOf(notification.request.content.data);
  if (key) remember([key]);
}

const SHOW = { shouldPlaySound: true, shouldSetBadge: false, shouldShowBanner: true, shouldShowList: true };
const HIDE = { shouldPlaySound: false, shouldSetBadge: false, shouldShowBanner: false, shouldShowList: false };

/** What a notification arriving while the app is open does: only a push for an event that already rang is dropped. */
export function presentation(notification: Notifications.Notification): Notifications.NotificationBehavior {
  const { trigger, content } = notification.request;
  const pushed = trigger !== null && 'type' in trigger && trigger.type === 'push';
  const key = pushed ? keyOf(content.data) : null;
  if (key === null) return SHOW;
  if (rung.has(key)) return HIDE;
  remember([key]);
  return SHOW;
}

/**
 * The events behind the notifications on the screen now. iOS hands back a push with our data; one Android drew itself
 * comes back without it, named by its tag (`expo-notifications://foreign_notifications?tag=<key>&id=0`).
 */
async function onScreen(): Promise<ReadonlySet<string>> {
  const shown = await Notifications.getPresentedNotificationsAsync().catch(() => []);
  return new Set(
    shown.flatMap(({ request }) => {
      const tag = /[?&]tag=([^&]*)/.exec(request.identifier)?.[1];
      return [keyOf(request.content.data) ?? (tag ? decodeURIComponent(tag) : request.identifier)];
    }),
  );
}

/** Of these alerts, the ones nothing rang for yet; all of them count as rung from now on. */
export async function notRungYet<T extends { key: string }>(alerts: readonly T[]): Promise<T[]> {
  if (!hasPush()) return [...alerts];
  const shown = await onScreen();
  const fresh = alerts.filter(({ key }) => !rung.has(key) && !shown.has(key));
  remember(alerts.map(({ key }) => key));
  return fresh;
}

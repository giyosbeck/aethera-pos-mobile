import * as Notifications from 'expo-notifications';
import { useRouter, useSegments } from 'expo-router';
import { useEffect, useRef } from 'react';

import { canControl } from '@/data/control';
import { allowedSegments, routeFor } from '@/data/route';
import { markRung } from '@/data/rung';
import { useSession } from '@/data/session';
import { notificationRoute } from '@/data/signal';

/**
 * A tapped notification opens its page (owner 2026-12-19: every notification opens its evidence in the app): camera
 * signal, ready dish, guest call, bron (`notificationRoute`). The tap that started the app waits until the guard has
 * put the signed-in person on their screen, so «back» leads there; each tap is handled once and then cleared, so a
 * later app start does not open it again. A camera message that is open gives way to the new page (2026-12-26: «back»
 * led through every old message of the evening); any other page stays under it, and «back» returns to it.
 */
export function SignalTaps() {
  const { loaded, saved } = useSession();
  const segments = useSegments();
  const router = useRouter();
  const response = Notifications.useLastNotificationResponse();
  const handled = useRef<string | null>(null);
  const target = routeFor(saved);
  const manager = canControl(saved.staff);
  const here = segments[0] ?? '';
  const ready = loaded && saved.staff !== null && !saved.menu && here !== '' && allowedSegments(target, saved.remote !== null).includes(here);
  useEffect(() => {
    if (response) markRung(response.notification);
  }, [response]);
  useEffect(() => {
    if (!ready || !response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const key = response.notification.request.identifier;
    if (handled.current === key) return;
    handled.current = key;
    Notifications.clearLastNotificationResponse();
    const route = notificationRoute(response.notification.request.content.data, manager);
    if (!route) return;
    if (here === 'signal') router.replace(route);
    else router.push(route);
  }, [ready, response, router, manager, here]);
  return null;
}

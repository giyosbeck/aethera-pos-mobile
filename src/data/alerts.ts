import { useQueryClient } from '@tanstack/react-query';
import { useAudioPlayer } from 'expo-audio';
import * as Notifications from 'expo-notifications';
import { useEffect, useRef } from 'react';
import { Platform, Vibration } from 'react-native';

import { keys } from './api';
import { alarmsIn, callsForManagers, callsToRing, newForStations, newlyReady, seatedForMe, seatedForWaiters, unattendedForWaiters } from './changes';
import type { Call, ItemEventData, OrdersResponse, SeatedEventData } from './contract';
import { localDay } from './control';
import { useLiveEvents } from './live';
import { eventKey, hasPush, notRungYet, presentation } from './rung';
import { useSession } from './session';

const READY_CHANNEL = 'ready';
/** Long-short-long: felt through a pocket, unlike a tap's tick. */
const READY_VIBRATION = [0, 500, 200, 500, 200, 500];

Notifications.setNotificationHandler({ handleNotification: async (notification) => presentation(notification) });

/** Asks once for the notification permission and makes the high-importance "ready" channel (heads-up on Android). */
export async function prepareNotifications(): Promise<void> {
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
  if (!current.granted && current.canAskAgain) await Notifications.requestPermissionsAsync();
}

export type ReadyText = (item: ItemEventData) => { title: string; body: string };

/**
 * Waiter: when a dish of one of MY open orders turns ready — vibrate and show a local notification, once per item.
 * Items already ready when the app opened are not announced (the first poll only learns the sequence number).
 */
export function useReadyAlerts(text: ReadyText) {
  const queryClient = useQueryClient();
  const announced = useRef(new Set<string>());

  useEffect(() => {
    prepareNotifications().catch(() => undefined);
  }, []);

  useLiveEvents((events) => {
    const mine = queryClient.getQueryData<OrdersResponse>(keys.myOrders);
    const myIds = new Set((mine?.orders ?? []).map((o) => o.id));
    const ready = newlyReady(events, myIds, announced.current);
    if (ready.length === 0) return;
    announced.current = new Set([...announced.current, ...ready.map((item) => item.id)]);
    void ring(ready.map((item) => ({ key: eventKey.ready(item.id), content: text(item), data: { orderId: item.order_id } })));
  });
}

type Ring = { key: string; content: { title: string; body: string }; data: Record<string, string> };

/** Vibrates and shows one notification per alert, except where a push already rang for the same event. */
async function ring(alerts: readonly Ring[]): Promise<void> {
  const fresh = await notRungYet(alerts);
  if (fresh.length === 0) return;
  Vibration.vibrate(READY_VIBRATION);
  fresh.forEach(({ key, content, data }) => {
    Notifications.scheduleNotificationAsync({
      // The push of the same event carries this as its tag: a late one replaces this notification, not joins it.
      ...(hasPush() ? { identifier: key } : {}),
      content: { ...content, sound: 'default', data },
      trigger: Platform.OS === 'android' ? { channelId: READY_CHANNEL } : null,
    }).catch(() => undefined);
  });
}

const callRings = (calls: readonly Call[], text: CallText): Ring[] =>
  calls.map((call) => ({ key: eventKey.call(call.id, call.rings), content: text(call), data: { callId: call.id } }));

export type CallText = (call: Call) => { title: string; body: string };

/**
 * Waiter: a guest pressed «call the waiter» / «the bill» on the table tablet — ring for my tables and for tables
 * without an order (every waiter). A call pressed again after 30 s rings again. After a pause the feed replays old
 * pages, so only calls the kassa still has open ring (if it cannot answer, they ring: better twice than never).
 */
export function useCallAlerts(myId: string | undefined, text: CallText) {
  const { api } = useSession();
  const rung = useRef(new Set<string>());
  useLiveEvents((events) => {
    if (!myId) return;
    const calls = callsToRing(events, myId, rung.current);
    if (calls.length === 0) return;
    rung.current = new Set([...rung.current, ...calls.map((call) => `${call.id}:${call.rings}`)]);
    api
      .openCalls()
      .then(
        (open) => calls.filter((call) => open.calls.some((o) => o.id === call.id)),
        () => calls,
      )
      .then((ringing) => ring(callRings(ringing, text)));
  });
}

/**
 * Manager and director (Sinov, kassa `calls_unassigned_to_managers`): a guest called from a table no waiter has
 * (NFC tag) — ring them instead of every waiter. Same open-call check as {@link useCallAlerts}.
 */
export function useManagerCalls(enabled: boolean, text: CallText) {
  const { api } = useSession();
  const rung = useRef(new Set<string>());
  useLiveEvents((events) => {
    if (!enabled) return;
    const calls = callsForManagers(events, rung.current);
    if (calls.length === 0) return;
    rung.current = new Set([...rung.current, ...calls.map((call) => `${call.id}:${call.rings}`)]);
    api
      .openCalls()
      .then(
        (open) => calls.filter((call) => open.calls.some((o) => o.id === call.id)),
        () => calls,
      )
      .then((ringing) => ring(callRings(ringing, text)));
  });
}

export type SeatedText = (seated: SeatedEventData) => { title: string; body: string };

/** Brons already told about, for the whole app run: the waiter home and the hub may both be listening. */
let toldSeated: ReadonlySet<string> = new Set();

/**
 * Kassa 0.1.14: someone opened a bill on a table where MY bron warns («Ha», or a phone that never asks) — vibrate and
 * show the kassa's message.
 */
export function useSeatedAlerts(myId: string | undefined, text: SeatedText) {
  useLiveEvents((events) => {
    if (!myId) return;
    const seated = seatedForMe(events, myId, toldSeated);
    if (seated.length === 0) return;
    toldSeated = new Set([...toldSeated, ...seated.map((s) => `${s.reservation.id}:${s.order_id}`)]);
    void ring(seated.map((s) => ({ key: eventKey.bron(s.reservation.id, s.order_id), content: text(s), data: { reservationId: s.reservation.id } })));
  });
}

/**
 * Manager and director: a camera alert of level warn/alarm → a heads-up with its title. The feed carries no text (it
 * is not filtered by role), so the title is read from `GET /v1/alerts`; if that fails, a plain «camera alert».
 */
export function useCameraAlarms(enabled: boolean, fallback: string) {
  const { api } = useSession();
  useEffect(() => {
    if (enabled) prepareNotifications().catch(() => undefined);
  }, [enabled]);
  useLiveEvents((events) => {
    const alarms = enabled ? alarmsIn(events) : [];
    if (alarms.length === 0) return;
    api
      .alerts()
      .then((day) => day.alerts)
      .catch(() => [])
      .then((known) => {
        // Someone already pressed «Koʻrdim» (a replayed page after a pause): no heads-up for it.
        const fresh = alarms.filter((alarm) => !known.some((a) => a.id === alarm.id && a.acked_at !== null));
        if (fresh.length === 0) return;
        void ring(
          fresh.map((alarm) => {
            const full = known.find((a) => a.id === alarm.id);
            // A tap opens the signal's page (`signalRoute`): its day, so one from 23:59 opens after midnight too.
            const day = localDay(0, full ? Date.parse(full.at) : Date.now());
            return {
              key: eventKey.alert(alarm.id),
              content: { title: full?.title ?? fallback, body: full?.text ?? '' },
              data: { alertId: alarm.id, day, ...(full?.table ? { table: full.table } : {}) },
            };
          }),
        );
      });
  });
}

export type UnattendedText = (table: string) => { title: string; body: string };

/** «Ofitsiant kelmadi» alerts already told, for the whole app run. */
let toldUnattended: ReadonlySet<string> = new Set();

/**
 * Waiters, where the kassa sets `camera_alerts_to_waiters` (Sinov, owner 2026-12-19): the camera saw guests at a
 * table nobody came to — vibrate and name the table. Built from the feed alone (a waiter cannot read `GET /v1/alerts`).
 */
export function useWaiterUnattended(enabled: boolean, text: UnattendedText) {
  useEffect(() => {
    if (enabled) prepareNotifications().catch(() => undefined);
  }, [enabled]);
  useLiveEvents((events) => {
    if (!enabled) return;
    const fresh = unattendedForWaiters(events, toldUnattended, Date.now());
    if (fresh.length === 0) return;
    toldUnattended = new Set([...toldUnattended, ...fresh.map((alert) => alert.id)]);
    // A tap opens the table's page: the feed's table and time are all a waiter's page shows.
    void ring(
      fresh.map((alert) => ({ key: eventKey.alert(alert.id), content: text(alert.table), data: { alertId: alert.id, table: alert.table, at: alert.at } })),
    );
  });
}

/** «Mehmon oʻtirdi» alerts already told, for the whole app run. */
let toldTableSeated: ReadonlySet<string> = new Set();

/**
 * Waiters, where the kassa sets `camera_alerts_to_waiters` (Sinov, owner 2026-12-19): the camera confirmed guests
 * sat down — a short buzz naming the table. A tap opens the signal page worded as a seating (`kind`).
 */
export function useWaiterSeated(enabled: boolean, text: UnattendedText) {
  useLiveEvents((events) => {
    if (!enabled) return;
    const fresh = seatedForWaiters(events, toldTableSeated, Date.now());
    if (fresh.length === 0) return;
    toldTableSeated = new Set([...toldTableSeated, ...fresh.map((alert) => alert.id)]);
    void ring(
      fresh.map((alert) => ({
        key: eventKey.alert(alert.id),
        content: text(alert.table),
        data: { alertId: alert.id, table: alert.table, at: alert.at, kind: 'table_seated' },
      })),
    );
  });
}

/** Kitchen: a chime when a new dish arrives for the stations this tablet shows. */
export function useNewOrderSound(chosen: readonly string[] | null) {
  const player = useAudioPlayer(require('../../assets/sounds/new-order.wav'));
  useLiveEvents((events) => {
    if (newForStations(events, chosen).length === 0) return;
    player.seekTo(0).catch(() => undefined);
    player.play();
  });
}

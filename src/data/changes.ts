import type { Call, ChangeEvent, ChangesResponse } from './contract';

/** The server sends at most this many events per poll; a full page means more are waiting. */
export const CHANGES_PAGE = 200;

export type Cursor = { since: number; reset: boolean; more: boolean };

/**
 * Where the next poll starts. A `seq` below ours means the kassa restarted (its counter began again): start over from
 * its `seq` and refetch everything, or the app would wait forever for numbers it already passed.
 */
export function nextCursor(since: number, response: ChangesResponse): Cursor {
  if (response.seq < since) return { since: response.seq, reset: true, more: false };
  const last = response.events.at(-1)?.seq ?? response.seq;
  const reached = Math.max(since, last);
  return { since: reached, reset: false, more: response.events.length >= CHANGES_PAGE && reached < response.seq };
}

/** The query roots (see api.ts `keys`) an event batch makes stale. */
export function staleRoots(events: ChangeEvent[]): Set<string> {
  return new Set(
    events.flatMap((event) => {
      switch (event.type) {
        case 'menu.updated':
          return ['menu'];
        case 'tables.updated':
          return ['tables'];
        case 'stock.updated':
          return ['stock', 'stationDays'];
        case 'station.sale':
          return ['stock', 'sales', 'stationDays'];
        case 'stock.spisat':
          // A «Spisat» or its cancel (0.1.13): the day's numbers and its list (the report only on open / pull-down).
          return ['stock', 'stationDays', 'spisat'];
        case 'ombor.updated':
          return ['ombor'];
        case 'inventory.updated':
          // A batch («Zagotovka», 0.1.7) or a purchase («Zakupka», 0.1.11) from a phone or the kassa: a new product
          // reaches the cook's picker, a new price the manager's list, a new qoldiq the ombor (0.1.13).
          return ['batches', 'purchases', 'products', 'ombor'];
        case 'call.created':
        case 'call.done':
          return ['calls'];
        case 'alert.created':
        case 'alert.acked':
          return ['alerts'];
        case 'rating.created':
          return ['ratings'];
        case 'reservation.created':
        case 'reservation.updated':
        case 'reservation.cancelled':
          // Kassa 0.1.14 «Bron»: the list and the hall (a table's warning line).
          return ['reservations', 'tables'];
        case 'reservation.arrived':
          // «Keldi» opened a bill and sent the dishes to the kitchens.
          return ['reservations', 'tables', 'orders', 'order', 'queue'];
        case 'reservation.seated':
          return ['reservations'];
        default:
          return ['tables', 'orders', 'order', 'queue'];
      }
    }),
  );
}

/** Items that just turned `ready` in one of the given orders and were not announced yet. */
export function newlyReady(events: ChangeEvent[], myOrderIds: ReadonlySet<string>, announced: ReadonlySet<string>) {
  return events.flatMap((event) =>
    event.type === 'item.status' && event.data.status === 'ready' && myOrderIds.has(event.data.order_id) && !announced.has(event.data.id)
      ? [event.data]
      : [],
  );
}

/**
 * Kassa 0.1.14: a bill was opened on a table where this person's bron warns — tell them (not when they opened it
 * themselves). Once per bron and bill, across replayed pages and screens.
 */
export function seatedForMe(events: ChangeEvent[], myId: string, told: ReadonlySet<string>) {
  return events.flatMap((event) =>
    event.type === 'reservation.seated' &&
    event.data.notify === myId &&
    event.data.by_id !== myId &&
    !told.has(`${event.data.reservation.id}:${event.data.order_id}`)
      ? [event.data]
      : [],
  );
}

/** New dishes for the stations this kitchen tablet shows (null = all) — the new-order chime. */
export function newForStations(events: ChangeEvent[], chosen: readonly string[] | null) {
  return events.filter((event) => event.type === 'item.created' && (chosen === null || chosen.includes(event.data.station)));
}

/** Open calls in a feed page that are not answered in the same page and not rung yet at this ring count. */
function openCallsIn(events: ChangeEvent[], rung: ReadonlySet<string>, mine: (call: Call) => boolean) {
  // A replayed page (after a pause) may already hold the answer: a call done in it never rings.
  const done = new Set(events.flatMap((event) => (event.type === 'call.done' ? [event.data.id] : [])));
  return events.flatMap((event) =>
    event.type === 'call.created' &&
    event.data.status === 'open' &&
    !done.has(event.data.id) &&
    mine(event.data) &&
    !rung.has(`${event.data.id}:${event.data.rings}`)
      ? [event.data]
      : [],
  );
}

/**
 * Guest calls (table tablet, NFC tag) this waiter must hear: their own table's (`waiter_id` = me) or a table without an
 * order (null, every waiter) — unless the kassa sends those to the managers (`to_managers`, Sinov). A call rung
 * again after 30 s comes back with the same id and more `rings`: ring again, once per ring.
 */
export function callsToRing(events: ChangeEvent[], myId: string, rung: ReadonlySet<string>) {
  return openCallsIn(events, rung, (call) => waiterOwnsCall(call, myId));
}

/**
 * A call a waiter answers (rings and shows «Bajarildi» on Stollar): their own table's, or a table without an order —
 * never one the kassa marks `to_managers` (Sinov NFC): that one is the managers', in «Nazorat» only.
 */
export function waiterOwnsCall(call: Pick<Call, 'waiter_id' | 'to_managers'>, myId: string | undefined): boolean {
  return (myId !== undefined && call.waiter_id === myId) || (call.waiter_id === null && call.to_managers !== true);
}

/** Manager and director: calls at a table no waiter has, where the kassa marks them `to_managers` (Sinov NFC). */
export function callsForManagers(events: ChangeEvent[], rung: ReadonlySet<string>) {
  return openCallsIn(events, rung, (call) => call.to_managers === true);
}

/** How old an «ofitsiant kelmadi» may be and still buzz: a phone back from the pocket gets the whole backlog. */
export const UNATTENDED_FRESH_MS = 10 * 60_000;

/**
 * Sinov (`camera_alerts_to_waiters`): a table nobody came to — for every waiter. Only events the kassa marked for
 * waiters; one told before, already «Koʻrdim» in the same page, or older than {@link UNATTENDED_FRESH_MS} by this
 * phone's clock does not buzz.
 */
export function unattendedForWaiters(events: ChangeEvent[], told: ReadonlySet<string>, now: number) {
  return markedForWaiters(events, told, now, 'table_unattended');
}

/**
 * Sinov (`camera_alerts_to_waiters`, owner 2026-12-19): the camera confirmed guests sat down at a table — a short
 * heads-up for every waiter. Same rules as {@link unattendedForWaiters}.
 */
export function seatedForWaiters(events: ChangeEvent[], told: ReadonlySet<string>, now: number) {
  return markedForWaiters(events, told, now, 'table_seated');
}

function markedForWaiters(events: ChangeEvent[], told: ReadonlySet<string>, now: number, kind: string) {
  const acked = new Set(events.flatMap((event) => (event.type === 'alert.acked' ? [event.data.id] : [])));
  const fresh = (at: string) => {
    const t = Date.parse(at);
    return Number.isNaN(t) || now - t <= UNATTENDED_FRESH_MS;
  };
  return events.flatMap((event) =>
    event.type === 'alert.created' &&
    event.data.kind === kind &&
    event.data.to_waiters === true &&
    typeof event.data.table === 'string' &&
    event.data.table.trim() !== '' &&
    !told.has(event.data.id) &&
    !acked.has(event.data.id) &&
    fresh(event.at)
      ? [{ id: event.data.id, table: event.data.table.trim(), at: event.at }]
      : [],
  );
}

/**
 * Camera alerts worth a heads-up for the manager and the director (`info` stays in the list only); one already seen
 * in the same (replayed) page does not ring.
 */
export function alarmsIn(events: ChangeEvent[]) {
  const acked = new Set(events.flatMap((event) => (event.type === 'alert.acked' ? [event.data.id] : [])));
  return events.flatMap((event) =>
    event.type === 'alert.created' && event.data.level !== 'info' && !acked.has(event.data.id) ? [event.data] : [],
  );
}

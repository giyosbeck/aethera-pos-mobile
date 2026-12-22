import type { Api } from './api';
import type { QueueItem, Staff } from './contract';
import { isApiError } from './http';

/** One order's dishes as one card on the kitchen screen. */
export type KitchenTicket = {
  orderId: string;
  tableName: string;
  waiterName: string;
  /** Minutes the oldest dish has waited. */
  minutes: number;
  late: boolean;
  items: QueueItem[];
};

/**
 * Groups the queue (oldest first, per contract) into cards by order, the longest-waiting first. A dish marked ready
 * leaves the board (owner 2026-12-10: like the kitchen TV, «Tayyor» takes it off; the waiter gets «olib keting»).
 */
export function toTickets(items: QueueItem[]): KitchenTicket[] {
  const open = items.filter((i) => i.status === 'new' || i.status === 'started');
  const byOrder = open.reduce<Map<string, QueueItem[]>>(
    (map, item) => new Map(map).set(item.order_id, [...(map.get(item.order_id) ?? []), item]),
    new Map(),
  );
  return [...byOrder.entries()]
    .map(([orderId, list]): KitchenTicket => {
      const first = list[0] as QueueItem;
      return {
        orderId,
        tableName: first.table_name,
        waiterName: first.waiter_name,
        minutes: Math.max(0, ...list.map((i) => i.minutes_waiting)),
        late: list.some((i) => i.late),
        items: list,
      };
    })
    .sort((a, b) => b.minutes - a.minutes);
}

/**
 * The one kitchen button, «Tayyor» (owner 2026-12-10: no «Boshladim»). The kassa only moves new → started → ready, so a
 * new dish takes both steps. A 409 `bad_transition` means someone else moved it first (another cook, or the waiter
 * served it): nothing to do, the board is read again. Any other error reaches the screen.
 */
export async function markReady(api: Pick<Api, 'setItemStatus'>, item: QueueItem): Promise<void> {
  const steps: ('started' | 'ready')[] = item.status === 'new' ? ['started', 'ready'] : item.status === 'started' ? ['ready'] : [];
  for (const status of steps) {
    try {
      await api.setItemStatus(item.id, { status });
    } catch (error) {
      // Already started by someone: go on to ready. Already past ready: done.
      if (!(isApiError(error) && error.status === 409 && error.code === 'bad_transition')) throw error;
      if (status === 'ready') return;
    }
  }
}

/**
 * The stations this tablet shows. A tablet works one screen (salatchi = salat; oshpaz = everything but salads, so
 * kabob/tandir orders are seen even without their own tablet): the choice is saved on the device. null = all.
 */
export type StationSet = readonly string[] | null;

/**
 * What this screen shows. A cook with a station in the kassa (shashlikchi, somsachi, salatchi — kassa 0.1.3) is locked
 * to it, on any phone they sign in on: no picking. Without one (kassa 0.1.2, an oshpaz on «all», manager on the
 * kitchen screen) the device's own choice applies; null = all.
 */
export const activeStations = (staff: Staff | null, deviceChoice: StationSet): StationSet =>
  staff?.station ? [staff.station] : deviceChoice;

export const inStations = (station: string, chosen: StationSet) => chosen === null || chosen.includes(station);

/** Tap on a station chip: from «all» to just this one; otherwise add/remove it; none left = all again. */
export function toggleStation(chosen: StationSet, station: string): StationSet {
  if (chosen === null) return [station];
  const next = chosen.includes(station) ? chosen.filter((s) => s !== station) : [...chosen, station];
  return next.length === 0 ? null : next;
}

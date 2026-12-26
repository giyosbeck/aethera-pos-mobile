import type { Cart } from './cart';
import type { MenuItem, Reservation, ReservationPatch, ReservationRequest, Staff, Zone } from './contract';
import { toRequest } from './cart';
import { useSupported } from './support';
import { useSection } from './version';

/**
 * «Bron» (kassa 0.1.14): a table booked for a day and time, dishes ordered ahead. It never locks the table: in its
 * warning window the table says «Bron 16:00 · 10 kishi» and opening a bill there asks «Ha / Yo'q» first (Ha also tells
 * the booker). «Keldi» opens the bill and sends the held dishes at that moment.
 */
export const canBook = (staff: Staff | null) =>
  staff?.role === 'waiter' || staff?.role === 'cashier' || staff?.role === 'manager' || staff?.role === 'admin';
/** Edit the header or add dishes to a booked bron: anyone who books (kassa: any waiter, not only the booker). */
export const canEditBron = canBook;
/** The waiter who booked it, the cashier, a manager or the director (another waiter gets 403). */
export const canCancelBron = (staff: Staff | null, bron: Reservation) =>
  staff !== null && (bron.created_by === staff.id || staff.role === 'cashier' || staff.role === 'manager' || staff.role === 'admin');
/** Minutes before a bron its table starts warning: a manager or the director sets it (kassa has no screen for it). */
export const canSetWarn = (staff: Staff | null) => staff?.role === 'manager' || staff?.role === 'admin';

/** The kassa has «Bron» (0.1.14+) and the restaurant did not switch it off (`bron`). */
export function useBronSupported(enabled: boolean): boolean {
  const on = useSection('bron') && enabled;
  return useSupported('bron', on) && on;
}

/** `count` days from the kassa's today (calendar arithmetic on the date itself, no time zone involved). */
export function bronDays(today: string, count = 7): string[] {
  const [y, m, d] = today.split('-').map(Number);
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(y!, m! - 1, d! + i)).toISOString().slice(0, 10));
}

/** «16:00» the way the kassa stores it (zero-padded). */
export const hhmm = (hour: number, minute: number) => `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

/** «16:45» → hour 16, minute 45 (the edit form's stepper + chips); anything else → the new-bron default 19:00. */
export function splitTime(time: string): { hour: number; minute: number } {
  const m = /^(\d{2}):(\d{2})$/.exec(time);
  return m ? { hour: Number(m[1]), minute: Number(m[2]) } : { hour: 19, minute: 0 };
}

/** «12.12» for a day chip. */
export const shortDay = (day: string) => `${day.slice(8, 10)}.${day.slice(5, 7)}`;

/**
 * Where «Keldi» may seat the bron's guests when its own table has a bill: no open bill and no warning bron (kassa rule),
 * the bron's own hall first (as the kassa offers them), the rest in the kassa's order.
 */
export const freeForArrival = (zones: readonly Zone[], ownZone?: string | null) =>
  [...zones.filter((z) => z.name === ownZone), ...zones.filter((z) => z.name !== ownZone)].flatMap((zone) =>
    zone.tables.filter((table) => table.open_order === null && !table.reservation?.warn).map((table) => ({ zone, table })),
  );

/** A bron for a later day than the kassa's today: today's stop-list does not apply to it (the kassa re-checks at «Keldi»). */
export const isLaterDay = (day: string, today: string | undefined) => today !== undefined && day > today;

/** A dish sold out today, offered for a later day's bron like any other (switched-off dishes stay hidden by the menu). */
export const orderableLater = (item: MenuItem): MenuItem => (item.stopped === true ? { ...item, stopped: false, active: true } : item);

/** The warning window one step (a whole hour) up or down, from any minute value the kassa holds (90 → 120 / 60). */
export const stepWarn = (minutes: number, up: boolean) =>
  up ? Math.min(1440, (Math.floor(minutes / 60) + 1) * 60) : Math.max(0, (Math.ceil(minutes / 60) - 1) * 60);

/** The window as hours and minutes, exactly (never rounded: 90 is 1 h 30 min, not 2 h). */
export const warnParts = (minutes: number) => ({ hours: Math.floor(minutes / 60), minutes: minutes % 60 });

export type BronHeader = { tableId: string; tableName: string; zoneName: string; day: string; time: string; guests: number; note: string };

/**
 * The cart a bron's dishes are picked into. It is keyed by the whole header: the same booking retried keeps its
 * `client_ref` (one bron), a changed table / day / time / guests / note is another cart (another bron, never the old one).
 */
export const bronCartKey = (h: BronHeader) => ['bron', h.tableId, h.day, h.time, h.guests, h.note.trim()].join('|');

/** Header + dishes in the one call the contract suggests («Tasdiqlash»); a bron may have no dishes. */
export function toReservationRequest(h: BronHeader, cart: Cart): ReservationRequest {
  const note = h.note.trim();
  return { client_ref: cart.ref, table_id: h.tableId, day: h.day, time: h.time, guests: h.guests, ...(note ? { note } : {}), items: toRequest(cart).items };
}

/** A booked bron as a header: the edit form starts from it, the add-dishes menu shows it. */
export const headerOf = (r: Reservation): BronHeader => ({
  tableId: r.table_id,
  tableName: r.table_name,
  zoneName: r.zone_name ?? '',
  day: r.day,
  time: r.time,
  guests: r.guests,
  note: r.note ?? '',
});

/**
 * Only what the edit changed (the kassa re-checks any `day` it gets — a booked bron of a past day keeps its day — and a
 * colleague's change to another field stays). An emptied note is sent as '' (clears it). Nothing changed → null.
 */
export function toReservationPatch(before: BronHeader, after: BronHeader): ReservationPatch | null {
  const note = after.note.trim();
  const patch: ReservationPatch = {
    ...(after.tableId !== before.tableId ? { table_id: after.tableId } : {}),
    ...(after.day !== before.day ? { day: after.day } : {}),
    ...(after.time !== before.time ? { time: after.time } : {}),
    ...(after.guests !== before.guests ? { guests: after.guests } : {}),
    ...(note !== before.note.trim() ? { note } : {}),
  };
  return Object.keys(patch).length > 0 ? patch : null;
}

/** Route params for the menu in bron mode (expo-router params are strings). */
export const bronParams = (h: BronHeader) => ({
  id: 'bron',
  tableId: h.tableId,
  tableName: h.tableName,
  zoneName: h.zoneName,
  day: h.day,
  time: h.time,
  guests: String(h.guests),
  note: h.note,
});

/** The menu in «add dishes to this booked bron» mode: the bron's header (title, stop-list day) + its id. */
export const bronAddParams = (r: Reservation) => ({ ...bronParams(headerOf(r)), addTo: r.id });

/** The bron the menu adds dishes to, or null (a new bron / an order). */
export const bronAddTo = (p: Record<string, string | string[] | undefined>): string | null =>
  typeof p.addTo === 'string' && p.addTo !== '' ? p.addTo : null;

/** The header back from the menu route, or null when it is not a valid bron (the menu then works for an order). */
export function bronFromParams(p: Record<string, string | string[] | undefined>): BronHeader | null {
  const one = (k: string) => (typeof p[k] === 'string' ? (p[k] as string) : '');
  const guests = Number(one('guests'));
  const header = { tableId: one('tableId'), tableName: one('tableName'), zoneName: one('zoneName'), day: one('day'), time: one('time'), guests, note: one('note') };
  const ok =
    one('id') === 'bron' &&
    header.tableId !== '' &&
    /^\d{4}-\d{2}-\d{2}$/.test(header.day) &&
    /^\d{2}:\d{2}$/.test(header.time) &&
    Number.isInteger(guests) &&
    guests >= 1 &&
    guests <= 500;
  return ok ? header : null;
}

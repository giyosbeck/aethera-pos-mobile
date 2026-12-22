import type { ChangeEvent, MenuItem, Order, Portion, Reservation, ReservationItem, Staff, TableReservation } from '../contract';

/**
 * «Bron» as kassa 0.1.14 has it (contract «Bron — reservations»): a bron never locks its table; from `warn_min` before
 * its time until its day ends the table warns, and a bill opened there tells the booker (`reservation.seated`). «Keldi»
 * opens the bill and sends the held dishes then (prices and stop-list of that moment). Local time = the phone's.
 */
export type BronContext = {
  now: () => number;
  iso: (ms?: number) => string;
  dayOf: (ms: number) => string;
  newId: (prefix: string) => string;
  emit: (type: ChangeEvent['type'], data: unknown) => void;
  fail: (status: number, code: string, message: string, extra?: Record<string, unknown>) => never;
  table: (id: unknown) => { id: string; name: string; zone_name: string } | null;
  portion: (id: unknown) => { item: MenuItem; portion: Portion } | null;
  /** The engine's own bill opening (409 `table_busy` with `order_id` when the table has one), without the bron hook. */
  openBill: (staff: Staff, tableId: string, guests: number) => Order;
  addDishes: (orderId: string, clientRef: string, items: { portion_id: string; qty: number; comment: string }[]) => Order;
  order: (id: string) => Order;
};
type Query = Record<string, string>;
type Body = Record<string, unknown>;
type Handler = (staff: Staff, query: Query, body: Body) => unknown;
type Stored = Omit<Reservation, 'warn' | 'warn_min'> & { client_ref: string };

const BOOKERS = ['waiter', 'cashier', 'manager', 'admin'];
const BOSSES = ['manager', 'admin'];
const DAY_MS = 86_400_000;
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00`));
const isTime = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
/** Local midnight of a `YYYY-MM-DD` (no zone suffix = local time) and the bron's own moment. */
const startOf = (day: string) => Date.parse(`${day}T00:00:00`);
const momentOf = (b: { day: string; time: string }) => Date.parse(`${b.day}T${b.time}:00`);

/** Switched off by the admin (a stop-listed dish is `active: false` too, but `stopped: true`: sold out for now). */
const switchedOff = (item: { active: boolean; stopped?: boolean }) => !item.active && item.stopped !== true;

export function createBron(ctx: BronContext) {
  let warnMin = 180;
  let brons: Stored[] = [];
  /** Add-dishes `client_ref` → bron id (a retried add returns the bron, adds nothing). */
  let batchRefs: Record<string, string> = {};
  const today = () => ctx.dayOf(ctx.now());

  const warns = (b: Stored) =>
    b.status === 'booked' && ctx.now() >= momentOf(b) - warnMin * 60_000 && ctx.now() < startOf(b.day) + DAY_MS;
  const view = (b: Stored): Reservation => {
    const { client_ref: _ref, ...rest } = b;
    return { ...rest, warn: warns(b), warn_min: warnMin };
  };
  const total = (items: ReservationItem[]) => items.reduce((n, i) => n + i.qty * i.price, 0);
  const changed = (type: 'reservation.created' | 'reservation.updated' | 'reservation.arrived' | 'reservation.cancelled', b: Stored) => {
    ctx.emit(type, view(b));
    ctx.emit('tables.updated', {});
  };
  const find = (id: string) => brons.find((b) => b.id === id) ?? ctx.fail(404, 'not_found', 'Bron topilmadi');

  /** The bron a table shows: the later of those that warn, else today's next one (warn false); null when none. */
  const onTable = (tableId: string): TableReservation | null => {
    const booked = brons.filter((b) => b.table_id === tableId && b.status === 'booked');
    const warning = booked.filter(warns).sort((a, b) => momentOf(b) - momentOf(a))[0];
    const next = booked.filter((b) => b.day === today() && momentOf(b) > ctx.now()).sort((a, b) => momentOf(a) - momentOf(b))[0];
    const shown = warning ?? next;
    return shown
      ? { id: shown.id, day: shown.day, time: shown.time, guests: shown.guests, note: shown.note, created_by_name: shown.created_by_name, warn: warns(shown), warn_min: warnMin }
      : null;
  };

  /** A bill opened on a table while its bron warns (any client): the booker is told. */
  const onBillOpened = (tableId: string, order: Order, by: Staff) => {
    const warning = brons.filter((b) => b.table_id === tableId && warns(b)).sort((a, b) => momentOf(b) - momentOf(a))[0];
    if (!warning) return;
    const at = new Date(ctx.now());
    const hhmm = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
    ctx.emit('reservation.seated', {
      reservation: view(warning), order_id: order.id, table_name: order.table_name, by_id: by.id, by_name: by.name, at: hhmm,
      notify: warning.created_by,
      message: `Bron qilingan ${order.table_name}-stolga mehmon oʻtqazildi (${hhmm}, ${by.name}) · bron ${warning.time}, ${warning.guests} kishi`,
    });
  };

  const toItems = (raw: unknown): ReservationItem[] => {
    if (raw === undefined || raw === null) return [];
    if (!Array.isArray(raw)) ctx.fail(400, 'bad_request', 'items roʻyxat boʻlishi kerak');
    return raw.map((line: unknown) => {
      const l = typeof line === 'object' && line !== null ? (line as Body) : {};
      const found = ctx.portion(l.portion_id) ?? ctx.fail(404, 'not_found', 'Taom topilmadi');
      // Off the menu (switched off) is refused; the stop-list is not checked: the bron is for later (contract).
      if (switchedOff(found.item)) ctx.fail(409, 'item_inactive', `«${found.item.name_uz}» hozir mavjud emas`);
      if (!isInt(l.qty, 1, 999)) ctx.fail(400, 'bad_request', 'Miqdor 1–999');
      return {
        id: ctx.newId('ri'), menu_item_id: found.item.id, portion_id: found.portion.id, name_uz: found.item.name_uz, name_ru: found.item.name_ru,
        label: found.portion.label, qty: l.qty as number, price: found.portion.price, comment: text(l.comment),
      };
    });
  };

  // The header checks of booking, shared with a later edit (kassa: the same checks).
  const checkDay = (v: unknown): string => {
    if (!isDay(v) || v < today() || startOf(v) > startOf(today()) + 366 * DAY_MS) ctx.fail(400, 'bad_request', 'Kun: bugundan 366 kungacha');
    return v as string;
  };
  const checkTime = (v: unknown): string => (isTime(v) ? v : ctx.fail(400, 'bad_request', 'Vaqt HH:MM'));
  const checkGuests = (v: unknown): number => (isInt(v, 1, 500) ? (v as number) : ctx.fail(400, 'bad_request', 'Mehmonlar 1–500'));
  const checkNote = (v: unknown): string => {
    const note = text(v);
    return note.length > 200 ? ctx.fail(400, 'bad_request', 'Izoh ≤ 200 belgi') : note;
  };
  const requireBooked = (b: Stored) => {
    if (b.status === 'arrived') ctx.fail(409, 'reservation_arrived', 'Mehmonlar kelgan: endi bu hisob');
    if (b.status === 'cancelled') ctx.fail(409, 'reservation_cancelled', 'Bron bekor qilingan');
  };
  const requireBooker = (staff: Staff) => {
    if (!BOOKERS.includes(staff.role)) ctx.fail(403, 'forbidden', 'Bu amal sizga ruxsat etilmagan');
  };

  const book = (staff: Staff, body: Body) => {
    if (!BOOKERS.includes(staff.role)) ctx.fail(403, 'forbidden', 'Bu amal sizga ruxsat etilmagan');
    const ref = text(body.client_ref);
    if (!ref) ctx.fail(400, 'bad_request', 'client_ref majburiy');
    const seen = brons.find((b) => b.client_ref === ref);
    if (seen) return { reservation: view(seen) };
    const table = ctx.table(body.table_id) ?? ctx.fail(404, 'not_found', 'Stol topilmadi');
    const day = checkDay(body.day);
    const time = checkTime(body.time);
    const guests = checkGuests(body.guests);
    const note = checkNote(body.note);
    const items = toItems(body.items);
    const stored: Stored = {
      id: ctx.newId('rs'), client_ref: ref, table_id: table.id, table_name: table.name, zone_name: table.zone_name, day,
      time, guests, note, status: 'booked', created_by: staff.id, created_by_name: staff.name,
      created_at: ctx.iso(), items, total: total(items), arrived_at: null, arrived_by_name: null, order_id: null,
      cancelled_at: null, cancelled_by_name: null, cancel_reason: null,
    };
    brons = [...brons, stored];
    changed('reservation.created', stored);
    return { reservation: view(stored) };
  };

  const list = (_staff: Staff, query: Query) => {
    const day = query.day || today();
    if (!isDay(day)) ctx.fail(400, 'bad_request', 'Sana notoʻgʻri');
    const rows = brons.filter((b) => b.day === day).sort((a, b) => a.time.localeCompare(b.time)).map(view);
    return { day, warn_min: warnMin, reservations: rows };
  };

  const arrived = (staff: Staff, id: string, body: Body) => {
    const b = find(id);
    if (b.status === 'cancelled') ctx.fail(409, 'reservation_cancelled', 'Bron bekor qilingan');
    if (b.status === 'arrived' && b.order_id) return { reservation: view(b), order: ctx.order(b.order_id) };
    const tableId = body.table_id === undefined ? b.table_id : body.table_id;
    const table = ctx.table(tableId) ?? ctx.fail(404, 'not_found', 'Stol topilmadi');
    const unavailable = b.items.flatMap((i) => {
      const found = ctx.portion(i.portion_id);
      if (!found || switchedOff(found.item)) return [`${i.name_uz} (mavjud emas)`];
      return found.item.stopped === true ? [`${i.name_uz} (stop-list)`] : [];
    });
    if (unavailable.length > 0) ctx.fail(409, 'bron_unavailable', `Hozir yoʻq: ${unavailable.join(', ')}`);
    const opened = ctx.openBill(staff, table.id, b.guests);
    const order = b.items.length > 0 ? ctx.addDishes(opened.id, `bron-${b.id}`, b.items.map((i) => ({ portion_id: i.portion_id, qty: i.qty, comment: i.comment }))) : opened;
    const done: Stored = { ...b, table_id: table.id, table_name: table.name, zone_name: table.zone_name, status: 'arrived', arrived_at: ctx.iso(), arrived_by_name: staff.name, order_id: order.id };
    brons = brons.map((x) => (x.id === id ? done : x));
    changed('reservation.arrived', done);
    return { reservation: view(done), order };
  };

  const cancel = (staff: Staff, id: string, body: Body) => {
    const b = find(id);
    const allowed = b.created_by === staff.id || ['cashier', ...BOSSES].includes(staff.role);
    if (!allowed) ctx.fail(403, 'forbidden', 'Bronni bron qilgan ofitsiant, kassir yoki menejer bekor qiladi');
    const reason = text(body.reason);
    if (!reason || reason.length > 200) ctx.fail(400, 'bad_request', 'Sababini yozing (≤ 200 belgi)');
    if (b.status === 'cancelled') return { reservation: view(b) };
    if (b.status === 'arrived') ctx.fail(409, 'reservation_arrived', 'Mehmonlar kelgan: bu endi hisob');
    const done: Stored = { ...b, status: 'cancelled', cancelled_at: ctx.iso(), cancelled_by_name: staff.name, cancel_reason: reason };
    brons = brons.map((x) => (x.id === id ? done : x));
    changed('reservation.cancelled', done);
    return { reservation: view(done) };
  };

  /** Another table, day, time, guests or note while booked; any waiter / cashier / manager / director (kassa TAKERS). */
  const update = (staff: Staff, id: string, body: Body) => {
    requireBooker(staff);
    const b = find(id);
    requireBooked(b);
    const table = body.table_id === undefined ? null : (ctx.table(body.table_id) ?? ctx.fail(404, 'not_found', 'Stol topilmadi'));
    const done: Stored = {
      ...b,
      ...(table ? { table_id: table.id, table_name: table.name, zone_name: table.zone_name } : {}),
      day: body.day === undefined ? b.day : checkDay(body.day),
      time: body.time === undefined ? b.time : checkTime(body.time),
      guests: body.guests === undefined ? b.guests : checkGuests(body.guests),
      note: body.note === undefined ? b.note : checkNote(body.note),
    };
    brons = brons.map((x) => (x.id === id ? done : x));
    changed('reservation.updated', done);
    return { reservation: view(done) };
  };

  /** Dishes added later; `client_ref` makes a retry add nothing twice (kassa `reservation_batches`). */
  const addItems = (staff: Staff, id: string, body: Body) => {
    requireBooker(staff);
    const ref = text(body.client_ref);
    if (!ref) ctx.fail(400, 'bad_request', 'client_ref majburiy');
    const seen = batchRefs[ref];
    if (seen) return { reservation: view(find(seen)) };
    if (!Array.isArray(body.items) || body.items.length === 0) ctx.fail(400, 'bad_request', "Taomlar ro'yxati bo'sh");
    const b = find(id);
    requireBooked(b);
    const items = [...b.items, ...toItems(body.items)];
    const done: Stored = { ...b, items, total: total(items) };
    brons = brons.map((x) => (x.id === id ? done : x));
    batchRefs = { ...batchRefs, [ref]: id };
    changed('reservation.updated', done);
    return { reservation: view(done) };
  };

  const removeItem = (staff: Staff, id: string, itemId: string) => {
    requireBooker(staff);
    const b = find(id);
    requireBooked(b);
    if (!b.items.some((i) => i.id === itemId)) ctx.fail(404, 'not_found', 'Taom topilmadi');
    const items = b.items.filter((i) => i.id !== itemId);
    const done: Stored = { ...b, items, total: total(items) };
    brons = brons.map((x) => (x.id === id ? done : x));
    changed('reservation.updated', done);
    return { reservation: view(done) };
  };

  const settings = (staff: Staff, body: Body | null) => {
    if (body === null) return { warn_min: warnMin };
    if (!BOSSES.includes(staff.role)) ctx.fail(403, 'forbidden', 'Menejer yoki direktor');
    if (!isInt(body.warn_min, 0, 1440)) ctx.fail(400, 'bad_request', 'warn_min 0–1440');
    warnMin = body.warn_min as number;
    ctx.emit('tables.updated', {});
    return { warn_min: warnMin };
  };

  return {
    onTable,
    onBillOpened,
    match(method: string, path: string): Handler | null {
      if (path === '/v1/reservations/settings') return (staff, _query, body) => settings(staff, method === 'POST' ? body : null);
      if (method === 'GET' && path === '/v1/reservations') return list;
      if (method === 'POST' && path === '/v1/reservations') return (staff, _query, body) => book(staff, body);
      const one = /^\/v1\/reservations\/([^/]+)$/.exec(path);
      if (method === 'GET' && one) return () => ({ reservation: view(find(decodeURIComponent(one[1] ?? ''))) });
      if (method === 'POST' && one) return (staff, _query, body) => update(staff, decodeURIComponent(one[1] ?? ''), body);
      const added = /^\/v1\/reservations\/([^/]+)\/items$/.exec(path);
      if (method === 'POST' && added) return (staff, _query, body) => addItems(staff, decodeURIComponent(added[1] ?? ''), body);
      const action = /^\/v1\/reservations\/([^/]+)\/(arrived|cancel)$/.exec(path);
      if (method === 'POST' && action) {
        const id = decodeURIComponent(action[1] ?? '');
        return (staff, _query, body) => (action[2] === 'arrived' ? arrived(staff, id, body) : cancel(staff, id, body));
      }
      const remove = /^\/v1\/reservations\/([^/]+)\/items\/([^/]+)\/remove$/.exec(path);
      if (method === 'POST' && remove) return (staff) => removeItem(staff, decodeURIComponent(remove[1] ?? ''), decodeURIComponent(remove[2] ?? ''));
      return null;
    },
  };
}

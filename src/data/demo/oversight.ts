/**
 * Demo of the manager's phone (kassa 0.1.15, contract «Manager's phone»): closed bills («Tushum» in detail — a fixed
 * sample, the demo never closes a bill), «Otkaz» (the audit of voids and discounts: a few sample rows plus every dish
 * voided in the demo), the paired devices with «Uzish», and the cooked-dish «otkaz» counts the station rows and the
 * daily report read. Kept apart from engine.ts, which owns orders, devices and sessions and hands this module a context.
 * Erasable TypeScript only (Node type stripping runs it in scripts/mock-server.mjs).
 */
import type { Bill, DailyReport, ListedDevice, MenuItem, Order, OrderItem, OtkazRow, Portion, Staff } from '../contract';

export type OversightContext = {
  now: () => number;
  iso: (ms?: number) => string;
  /** Kassa-local `YYYY-MM-DD`. */
  dayOf: (ms: number) => string;
  fail: (status: number, code: string, message: string) => never;
  /** Every orderable portion, for the sample bills (read on first use: the engine builds its menu after this module). */
  portions: () => { item: MenuItem; portion: Portion }[];
  /** The live orders (open bills): their voids and the «open now» numbers. */
  orders: () => Order[];
  devices: () => { id: string; name: string; kind: string; created_at: string }[];
  lastLogin: (deviceId: string) => ListedDevice['last_login'];
  /** «Uzish»: the device and every session on it are gone (its next call → 401 `device_unknown`). */
  revoke: (deviceId: string) => void;
};
type Query = Record<string, string>;
type Handler = (staff: Staff, deviceId: string, query: Query) => unknown;
type ClosedBill = { order: Order; bill: Bill };

const MINUTE = 60_000;
const BOSSES = ['manager', 'admin'];
const PAGE = 50;
const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00`));
const cooked = (i: OrderItem) => i.status === 'void' && (i.ready_at !== null || i.served_at !== null);

export function createOversight(ctx: OversightContext) {
  const t = ctx.now();
  let audit: OtkazRow[] = [];
  let revoked: ListedDevice[] = [];
  let nextAudit = 1;
  let sample: ClosedBill[] | null = null;

  const record = (row: Omit<OtkazRow, 'id'>): void => {
    audit = [...audit, { ...row, id: nextAudit }];
    nextAudit += 1;
  };

  /** Four sample bills: three closed today (one with a discount, one with the service taken off), one yesterday. */
  const bills = (): ClosedBill[] => {
    if (sample) return sample;
    const p = ctx.portions();
    const pick = (n: number) => p[n % Math.max(p.length, 1)];
    const close = (
      id: string, table: string, waiter: [string, string], guests: number, closedMin: number,
      lines: [number, number][], discount: { amount: number; reason: string } | null, servicePct: number,
      payments: (total: number) => Bill['payments'],
    ): ClosedBill => {
      const at = (min: number) => ctx.iso(t - min * MINUTE);
      const items = lines.flatMap(([n, qty], index): OrderItem[] => {
        const found = pick(n);
        if (!found) return [];
        return [{
          id: `${id}-i${index}`, menu_item_id: found.item.id, portion_id: found.portion.id, name_uz: found.item.name_uz,
          name_ru: found.item.name_ru, label: found.portion.label, qty, price: found.portion.price, comment: '',
          station: found.item.station, status: 'served', sent_at: at(closedMin + 60), started_at: at(closedMin + 55),
          ready_at: at(closedMin + 45), served_at: at(closedMin + 44), void_reason: null,
        }];
      });
      const subtotal = items.reduce((n, i) => n + i.price * i.qty, 0);
      const off = discount?.amount ?? 0;
      const service = Math.round(((subtotal - off) * servicePct) / 100);
      const total = subtotal - off + service;
      const order: Order = {
        id, table_id: `tbl-${table.toLowerCase().replace(' ', '')}`, table_name: table, waiter_id: waiter[0], waiter_name: waiter[1],
        status: 'closed', guests, opened_at: at(closedMin + 70), closed_at: at(closedMin), items, subtotal, discount: off,
        service_pct: servicePct, service, total,
      };
      const bill: Bill = {
        id, table, waiter_name: waiter[1], guests, opened_at: order.opened_at, closed_at: at(closedMin), closed_by: 'Admin',
        subtotal, discount: off, discount_reason: discount?.reason ?? null, service_pct: servicePct, service, total,
        payments: payments(total), receipt_missing: false,
      };
      return { order, bill };
    };
    const aziz: [string, string] = ['stf-1', 'Aziz'];
    const dilshod: [string, string] = ['stf-2', 'Dilshod'];
    const sinceMidnight = (t - Date.parse(`${ctx.dayOf(t)}T00:00:00`)) / MINUTE;
    sample = [
      close('bill-4', '2', dilshod, 2, sinceMidnight + 150, [[1, 2]], null, 10, (total) => [{ method: 'cash', amount: total }]),
      close('bill-1', '5', aziz, 3, Math.max(1, Math.min(95, sinceMidnight - 3)), [[0, 2], [1, 1]], null, 10, (total) => [{ method: 'cash', amount: total }]),
      close('bill-2', 'A1', dilshod, 4, Math.max(1, Math.min(40, sinceMidnight - 2)), [[2, 1], [3, 2], [0, 1]], { amount: 20000, reason: 'Doimiy mijoz' }, 10,
        (total) => {
          const card = Math.min(100000, Math.round(total / 2));
          return [{ method: 'card', amount: card }, { method: 'cash', amount: total - card }];
        }),
      close('bill-3', 'VIP 1', aziz, 6, Math.max(1, Math.min(15, sinceMidnight - 1)), [[1, 3], [4, 2]], null, 0, (total) => [{ method: 'click', amount: total }]),
    ];
    const [, , second, third] = sample;
    if (second && third) {
      record({ at: second.bill.closed_at, action: 'order.discount', staff_name: 'Admin', entity: 'order', entity_id: second.bill.id,
        table: second.bill.table, name: null, qty: null, amount: second.bill.discount, reason: 'Doimiy mijoz', details: { kind: 'sum' } });
      record({ at: third.bill.closed_at, action: 'order.service_pct', staff_name: 'Sardor (menejer)', entity: 'order', entity_id: third.bill.id,
        table: third.bill.table, name: null, qty: null, amount: null, reason: 'Tugʻilgan kun', details: { old: 10, new: 0 } });
    }
    record({ at: ctx.iso(t - 30 * MINUTE), action: 'purchase.voided', staff_name: 'Sardor (menejer)', entity: 'purchase', entity_id: 'pur-x',
      table: null, name: 'Piyoz', qty: null, amount: 120000, reason: 'Narx xato yozildi', details: null });
    return sample;
  };

  const boss = (staff: Staff) => {
    if (!BOSSES.includes(staff.role)) ctx.fail(403, 'forbidden', "Bu amal sizga ruxsat etilmagan");
  };
  const dayParam = (query: Query) => {
    const day = query.day ?? ctx.dayOf(ctx.now());
    return isDay(day) ? day : ctx.fail(400, 'bad_request', 'Sana notoʻgʻri');
  };
  /** Newest first, `limit` 1–200, the cursor = how many rows came before (opaque to the phone). */
  const page = <T>(rows: T[], query: Query): { next_cursor: string | null; rows: T[] } => {
    const limit = query.limit === undefined ? PAGE : Number(query.limit);
    const start = query.cursor === undefined ? 0 : Number(query.cursor);
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) ctx.fail(400, 'bad_request', 'limit: 1–200');
    if (!Number.isInteger(start) || start < 0) ctx.fail(400, 'bad_request', 'cursor notoʻgʻri');
    return { rows: rows.slice(start, start + limit), next_cursor: start + limit < rows.length ? String(start + limit) : null };
  };
  const newestFirst = <T>(rows: T[], at: (row: T) => string) => [...rows].sort((a, b) => at(b).localeCompare(at(a)));

  const summary = (day: string, list: Bill[]): DailyReport['sales'] => {
    const add = (acc: [string, number][], key: string, amount: number): [string, number][] =>
      acc.some(([k]) => k === key) ? acc.map(([k, v]) => [k, k === key ? v + amount : v] as [string, number]) : [...acc, [key, amount]];
    const open = ctx.orders().filter((o) => o.status === 'open');
    return {
      orders_closed: list.length, total: list.reduce((n, b) => n + b.total, 0), discounts: list.reduce((n, b) => n + b.discount, 0),
      service: list.reduce((n, b) => n + b.service, 0),
      by_method: list.flatMap((b) => b.payments).reduce<[string, number][]>((acc, p) => add(acc, p.method, p.amount), []),
      by_waiter: list.reduce<[string, number, number][]>((acc, b) => {
        const name = b.waiter_name ?? '—';
        const seen = acc.find(([n]) => n === name);
        return seen ? acc.map((row) => (row[0] === name ? [name, row[1] + 1, row[2] + b.total] : row)) : [...acc, [name, 1, b.total]];
      }, []),
      open_orders: day === ctx.dayOf(ctx.now()) ? open.length : 0, open_total: day === ctx.dayOf(ctx.now()) ? open.reduce((n, o) => n + o.total, 0) : 0,
      counter_sales: 0, counter_total: 0,
    };
  };

  const listBills: Handler = (staff, _device, query) => {
    boss(staff);
    const day = dayParam(query);
    const ofDay = newestFirst(bills().map((b) => b.bill).filter((b) => ctx.dayOf(Date.parse(b.closed_at)) === day), (b) => b.closed_at);
    const { rows, next_cursor } = page(ofDay, query);
    return { day, next_cursor, bills: rows, summary: query.cursor === undefined ? summary(day, ofDay) : null };
  };
  const listOtkaz: Handler = (staff, _device, query) => {
    boss(staff);
    bills();
    const day = dayParam(query);
    const ofDay = newestFirst(audit.filter((r) => ctx.dayOf(Date.parse(r.at)) === day), (r) => r.at);
    const { rows, next_cursor } = page(ofDay, query);
    return { day, next_cursor, items: rows };
  };
  const row = (d: { id: string; name: string; kind: string; created_at: string }, deviceId: string): ListedDevice => {
    const login = ctx.lastLogin(d.id);
    return {
      id: d.id, name: d.name, kind: d.kind, station: null, created_at: d.created_at, last_seen_at: login?.at ?? null, revoked_at: null,
      replaced: false, last_login: login, this_device: d.id === deviceId,
    };
  };
  const listDevices: Handler = (staff, deviceId, query) => {
    boss(staff);
    const status = query.status ?? 'active';
    if (status !== 'active' && status !== 'all') ctx.fail(400, 'bad_request', 'status: active | all');
    const active = ctx.devices().map((d) => row(d, deviceId));
    const { rows, next_cursor } = page(newestFirst(status === 'all' ? [...active, ...revoked] : active, (d) => d.created_at), query);
    return { next_cursor, devices: rows };
  };
  const revoke = (id: string): Handler => (staff, deviceId) => {
    boss(staff);
    const gone = revoked.find((d) => d.id === id);
    if (gone) return { device: gone };
    const found = ctx.devices().find((d) => d.id === id) ?? ctx.fail(404, 'not_found', 'Qurilma topilmadi');
    if (found.id === deviceId) ctx.fail(409, 'own_device', "Bu sizning qurilmangiz — «Chiqish»ni bosing");
    const done: ListedDevice = { ...row(found, deviceId), revoked_at: ctx.iso(), last_login: null };
    ctx.revoke(found.id);
    revoked = [...revoked, done];
    return { device: done };
  };

  /** Pieces of a dish cooked for a table that day and then cancelled (kassa: void with ready_at or served_at set). */
  const otkazOf = (day: string, menuItemId: string): number =>
    ctx.orders().flatMap((o) => o.items)
      .filter((i) => cooked(i) && i.menu_item_id === menuItemId && ctx.dayOf(Date.parse(i.sent_at)) === day)
      .reduce((n, i) => n + i.qty, 0);

  return {
    match(method: string, path: string): Handler | null {
      if (method === 'GET' && path === '/v1/reports/bills') return listBills;
      if (method === 'GET' && path === '/v1/reports/otkaz') return listOtkaz;
      if (method === 'GET' && path === '/v1/devices') return listDevices;
      const revokeMatch = /^\/v1\/devices\/([^/]+)\/revoke$/.exec(path);
      return method === 'POST' && revokeMatch ? revoke(decodeURIComponent(revokeMatch[1] ?? '')) : null;
    },
    /** A dish voided in the demo goes to «Otkaz» as the kassa writes it (`details.from` = its status before). */
    voided(staff: Staff, order: Order, item: OrderItem, reason: string): void {
      record({ at: ctx.iso(), action: 'item.void', staff_name: staff.name, entity: 'order_item', entity_id: item.id, table: order.table_name,
        name: item.name_uz, qty: item.qty, amount: item.qty * item.price, reason, details: { order_id: order.id, from: item.status } });
    },
    /** A sample closed bill, for `GET /v1/orders/:id` (its dishes). */
    order: (id: string): Order | null => bills().find((b) => b.order.id === id)?.order ?? null,
    otkazOf,
    /** The daily report's loss line (by the day the dish was sent). */
    otkazReport(day: string): { items: number; qty: number; sum: number } {
      const rows = ctx.orders().flatMap((o) => o.items).filter((i) => cooked(i) && ctx.dayOf(Date.parse(i.sent_at)) === day);
      return { items: rows.length, qty: rows.reduce((n, i) => n + i.qty, 0), sum: rows.reduce((n, i) => n + i.qty * i.price, 0) };
    },
  };
}

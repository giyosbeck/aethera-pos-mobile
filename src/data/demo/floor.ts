/**
 * Demo of the floor-control endpoints: guest-tablet calls (kassa 0.1.6), camera alerts (0.1.5), guest ratings and the
 * director's daily report (0.1.6; its sales/delivery figures are a fixed sample, the rest comes from this module). Kept apart from engine.ts, which owns tables, orders and the change feed and hands this module a context.
 * Erasable TypeScript only (Node type stripping runs it in scripts/mock-server.mjs).
 */
import type { AlertsResponse, Call, CameraAlert, ChangeEvent, DailyReportResponse, Rating, RatingsSummary, ReportThresholds, Staff } from '../contract';

export type FloorContext = {
  now: () => number;
  iso: (ms?: number) => string;
  /** Kassa-local `YYYY-MM-DD`. */
  dayOf: (ms: number) => string;
  emit: (type: ChangeEvent['type'], data: unknown) => void;
  fail: (status: number, code: string, message: string) => never;
  /** Mock server only (`MOCK_CLIP_URL`): a camera GIF link for the «ofitsiant kelmadi» alerts, to test the signal page. */
  clipUrl?: string;
};
type Query = Record<string, string>;
type Body = Record<string, unknown>;
type Handler = (staff: Staff, query: Query, body: Body) => unknown;

const MINUTE = 60_000;
const TILL = ['manager', 'admin'];

export function createFloor(ctx: FloorContext) {
  const t = ctx.now();
  const forbid = (staff: Staff, roles: string[]) => {
    if (!roles.includes(staff.role)) ctx.fail(403, 'forbidden', "Bu amal sizga ruxsat etilmagan");
  };

  let calls: Call[] = [
    {
      id: 'call-1', table_id: 'tbl-3', table_name: '3', zone_name: 'Asosiy zal', kind: 'bill', status: 'open',
      at: ctx.iso(t - 2 * MINUTE), last_ring_at: ctx.iso(t - 2 * MINUTE), rings: 1, waiter_id: 'stf-1', waiter_name: 'Aziz',
      done_at: null, done_by_name: null,
    },
  ];
  const alert = (id: string, ago: number, kind: string, level: CameraAlert['level'], title: string, text: string, table: string | null): CameraAlert => ({
    id, at: ctx.iso(t - ago * MINUTE), received_at: ctx.iso(t - ago * MINUTE), kind, level, zone: 'Asosiy zal', table,
    camera: 'C3', title, text, clip_url: kind === 'table_unattended' ? (ctx.clipUrl ?? null) : null, acked_by: null, acked_at: null,
  });
  let alerts: CameraAlert[] = [
    alert('al-1', 75, 'daily_report', 'info', 'Kun yakuni: kamera hisoboti',
      'Mehmonlar: 214. Ofitsiant kechikishi (5 daq+): 3 marta. Eng band soat: 19:00–20:00.', null),
    alert('al-2', 18, 'table_unattended', 'warn', '6-stol: 7 daqiqa ofitsiant kelmadi', 'Mehmonlar 19:42 da oʻtirdi, hali hech kim kelmadi.', '6'),
    alert('al-3', 4, 'table_unattended', 'alarm', '3-stol: 12 daqiqa kutish', 'Mehmon qoʻl koʻtardi, 12 daqiqa javob yoʻq.', '3'),
  ];
  const ratings: Rating[] = [
    ['r-1', 50, 'tbl-3', '3', 'stf-1', 'Aziz', 5, 4, 5, 5, 'Osh juda mazali'],
    ['r-2', 30, 'tbl-a2', 'A2', 'stf-2', 'Dilshod', 4, 5, 4, 3, ''],
    ['r-3', 10, 'tbl-5', '5', 'stf-1', 'Aziz', 3, 4, 4, 4, 'Choy sovuq keldi'],
  ].map(([id, ago, tableId, tableName, waiterId, waiterName, food, interior, overall, waiter, comment]) => ({
    id: String(id), at: ctx.iso(t - Number(ago) * MINUTE), table_id: String(tableId), table_name: String(tableName),
    order_id: null, waiter_id: String(waiterId), waiter_name: String(waiterName), food: Number(food),
    interior: Number(interior), overall: Number(overall), waiter: Number(waiter), comment: String(comment),
  }));

  const openCalls = (): { calls: Call[] } => ({ calls: calls.filter((c) => c.status === 'open') });
  const callDone = (staff: Staff, id: string): Call => {
    forbid(staff, ['waiter', 'cashier', 'manager', 'admin']);
    const call = calls.find((c) => c.id === id) ?? ctx.fail(404, 'not_found', 'Chaqiruv topilmadi');
    if (call.status === 'done') return call;
    const done: Call = { ...call, status: 'done', done_at: ctx.iso(), done_by_name: staff.name };
    calls = calls.map((c) => (c.id === id ? done : c));
    ctx.emit('call.done', done);
    return done;
  };

  const listAlerts = (staff: Staff, query: Query): AlertsResponse => {
    forbid(staff, TILL);
    const date = query.date || ctx.dayOf(ctx.now());
    const today = alerts.filter((a) => ctx.dayOf(Date.parse(a.at)) === date).sort((a, b) => b.at.localeCompare(a.at));
    const kinds = [...new Set(today.map((a) => a.kind))];
    return {
      date, total: today.length, unacked: today.filter((a) => a.acked_at === null).length,
      by_kind: kinds.map((kind) => {
        const of = today.filter((a) => a.kind === kind);
        return { kind, level: of[0]?.level ?? 'info', count: of.length, unacked: of.filter((a) => a.acked_at === null).length };
      }),
      reports: today.filter((a) => a.kind === 'daily_report'),
      alerts: today.filter((a) => a.kind !== 'daily_report'),
    };
  };
  const ack = (staff: Staff, id: string): CameraAlert => {
    forbid(staff, TILL);
    const found = alerts.find((a) => a.id === id) ?? ctx.fail(404, 'not_found', 'Ogohlantirish topilmadi');
    if (found.acked_at !== null) return found;
    const acked: CameraAlert = { ...found, acked_by: staff.name, acked_at: ctx.iso() };
    alerts = alerts.map((a) => (a.id === id ? acked : a));
    ctx.emit('alert.acked', { id, by: staff.name });
    return acked;
  };

  /** `POST /v1/alerts` from the camera device: stored once per id; the feed gets `alert.created` (no text). */
  const ingest = (body: Body): CameraAlert => {
    const str = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
    const id = str(body.id) ?? ctx.fail(400, 'bad_request', 'id kerak');
    const known = alerts.find((a) => a.id === id);
    if (known) return known;
    const level = body.level === 'warn' || body.level === 'alarm' ? body.level : 'info';
    const sent = str(body.at);
    const at = sent !== null && Number.isFinite(Date.parse(sent)) ? sent : ctx.iso();
    const alert: CameraAlert = {
      id, at, received_at: ctx.iso(), kind: str(body.kind) ?? 'camera', level, zone: str(body.zone), table: str(body.table),
      camera: str(body.camera), title: str(body.title) ?? 'Kamera', text: str(body.text) ?? '', clip_url: str(body.clip_url),
      acked_by: null, acked_at: null,
    };
    alerts = [...alerts, alert];
    ctx.emit('alert.created', { id, kind: alert.kind, level, ...(alert.table ? { table: alert.table } : {}) });
    return alert;
  };

  const avg = (values: number[]) => (values.length === 0 ? null : Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10);
  const summary = (staff: Staff, query: Query): RatingsSummary => {
    forbid(staff, TILL);
    const from = query.from || ctx.dayOf(ctx.now());
    const to = query.to || from;
    const inRange = ratings.filter((r) => ctx.dayOf(Date.parse(r.at)) >= from && ctx.dayOf(Date.parse(r.at)) <= to);
    const waiters = [...new Set(inRange.map((r) => r.waiter_id))];
    return {
      from, to, count: inRange.length,
      avg: { food: avg(inRange.map((r) => r.food)), interior: avg(inRange.map((r) => r.interior)), overall: avg(inRange.map((r) => r.overall)), waiter: avg(inRange.map((r) => r.waiter)) },
      by_waiter: waiters.map((id) => {
        const of = inRange.filter((r) => r.waiter_id === id);
        return { waiter_id: id, waiter_name: of[0]?.waiter_name ?? null, count: of.length, avg_waiter: avg(of.map((r) => r.waiter)), avg_overall: avg(of.map((r) => r.overall)) };
      }),
      latest: [...inRange].sort((a, b) => b.at.localeCompare(a.at)),
    };
  };

  let thresholds: ReportThresholds = { delivery_late_min: 5, call_late_min: 2 };
  const secs = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 1000);
  const report = (staff: Staff, query: Query): DailyReportResponse => {
    forbid(staff, TILL);
    const day = query.day || ctx.dayOf(ctx.now());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) ctx.fail(400, 'bad_request', 'Sana notoʻgʻri');
    const camera = listAlerts(staff, { date: day });
    const rated = summary(staff, { from: day, to: day });
    const dayCalls = calls.filter((c) => ctx.dayOf(Date.parse(c.at)) === day);
    const waits = dayCalls.flatMap((c) => (c.done_at ? [secs(c.at, c.done_at)] : []));
    const alarms = camera.alerts.filter((a) => a.level === 'alarm').length;
    const ready = (min: number) => ctx.iso(t - min * MINUTE);
    return {
      report: {
        day, thresholds,
        sales: {
          // Since kassa 0.1.11 `total` also holds the counter sales, listed apart as counter_sales / counter_total.
          orders_closed: 14, total: 3_870_000, discounts: 45_000, service: 0, open_orders: 3, open_total: 437_400, counter_sales: 9, counter_total: 340_000,
          by_method: [['cash', 2_450_000], ['card', 980_000], ['click', 440_000], ['payme', 0]],
          by_waiter: [['Aziz', 9, 2_310_000], ['Dilshod', 5, 1_560_000]],
        },
        stock: { start: 160, to_tables: 52, takeaway: 40, remaining: 68, takeaway_sum: 360_000, takeaway_cash: 340_000, sales: 6, sold_out: 0 },
        delivery: {
          served: 38, avg_sec: 192, max_sec: 610, late: 3, not_served: 1,
          by_waiter: [
            { waiter_id: 'stf-1', waiter_name: 'Aziz', served: 24, late: 2, avg_sec: 205 },
            { waiter_id: 'stf-2', waiter_name: 'Dilshod', served: 14, late: 1, avg_sec: 170 },
          ],
          worst: [
            { table: '6', item: 'Lagʻmon', waiter_name: 'Aziz', ready_at: ready(95), served_at: ready(85), sec: 610 },
            { table: '2', item: 'Shoʻrva', waiter_name: 'Dilshod', ready_at: ready(70), served_at: ready(63), sec: 420 },
          ],
        },
        calls: {
          total: dayCalls.length, answered: waits.length, avg_sec: waits.length ? Math.round(waits.reduce((a, b) => a + b, 0) / waits.length) : null,
          max_sec: waits.length ? Math.max(...waits) : null, late: waits.filter((s) => s > thresholds.call_late_min * 60).length,
          open: dayCalls.filter((c) => c.status === 'open').length, repeat_rings: dayCalls.filter((c) => c.rings > 1).length,
        },
        ratings: { count: rated.count, low: rated.latest.filter((r) => r.overall <= 2).length, avg: rated.avg, by_waiter: rated.by_waiter },
        camera: { total: camera.total, unacked: camera.unacked, alarms, by_kind: camera.by_kind, reports: camera.reports.map((r) => r.text) },
        suspicious: { count: 2 + 0 + alarms + 1, void_items: 2, void_sum: 85_000, station_sale_voids: 0, camera_alarms: alarms, discounted_orders: 1 },
      },
    };
  };
  const settings = (staff: Staff, body: Body) => {
    forbid(staff, ['admin']);
    const minutes = (value: unknown, old: number) => {
      if (value === undefined) return old;
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 120) ctx.fail(400, 'bad_request', '1–120 daqiqa');
      return value;
    };
    thresholds = { delivery_late_min: minutes(body.delivery_late_min, thresholds.delivery_late_min), call_late_min: minutes(body.call_late_min, thresholds.call_late_min) };
    return { thresholds };
  };

  /** The handler for a request this module serves, or null (the engine answers it, or says 404). */
  return {
    ingest,
    match(method: string, path: string): Handler | null {
      if (method === 'GET' && path === '/v1/reports/daily') return report;
      if (method === 'POST' && path === '/v1/reports/settings') return (staff, _query, body) => settings(staff, body);
      if (method === 'GET' && path === '/v1/calls') return () => openCalls();
      if (method === 'GET' && path === '/v1/alerts') return listAlerts;
      if (method === 'GET' && path === '/v1/ratings/summary') return summary;
      const done = /^\/v1\/calls\/([^/]+)\/done$/.exec(path);
      if (method === 'POST' && done) return (staff) => callDone(staff, decodeURIComponent(done[1] ?? ''));
      const acked = /^\/v1\/alerts\/([^/]+)\/ack$/.exec(path);
      if (method === 'POST' && acked) return (staff) => ack(staff, decodeURIComponent(acked[1] ?? ''));
      return null;
    },
  };
}

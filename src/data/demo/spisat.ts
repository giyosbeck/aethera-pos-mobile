import type { ChangeEvent, DailyReport, DishDay, MenuItem, Staff, StationDay, Writeoff } from '../contract';

/**
 * Station days and «Spisat» as kassa 0.1.13 has them (contract «Station days and Spisat»): nothing rolls into tomorrow;
 * per dish per day jami (= the day's «bor son» start here) − sotildi − spisat − otkaz (0.1.15) = qoldi; what nobody wrote off is the
 * day's «hisobsiz». The cook writes off today at their own station, a manager / the director today or yesterday, and
 * only they cancel (with a reason). Imports stay relative with `.ts`-free type imports: Node type stripping runs this.
 */
export type SpisatContext = {
  now: () => number;
  iso: (ms?: number) => string;
  dayOf: (ms: number) => string;
  newId: (prefix: string) => string;
  emit: (type: ChangeEvent['type'], data: unknown) => void;
  fail: (status: number, code: string, message: string) => never;
  dishes: () => MenuItem[];
  /** The day's «bor son» start of a dish, null when it was not tracked that day. */
  startOf: (day: string, menuItemId: string) => number | null;
  toTables: (day: string, menuItemId: string) => number;
  takeaway: (day: string, menuItemId: string) => number;
  /** Kassa 0.1.15: pieces cooked for a table, then cancelled («otkaz»): used up, not sold, not back in stock. */
  otkaz: (day: string, menuItemId: string) => number;
  /** The engine's own `stock.updated` for a dish (with `start` / `remaining`, as the kassa sends it). */
  stockChanged: (day: string, menuItemId: string) => void;
};
type Query = Record<string, string>;
type Body = Record<string, unknown>;
type Handler = (staff: Staff, query: Query, body: Body) => unknown;

const DAY_MS = 86_400_000;
const MAX_QTY = 100_000;
const BOSSES = ['manager', 'admin'];
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const shift = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

export function createSpisat(ctx: SpisatContext) {
  let writeoffs: Writeoff[] = [];
  const today = () => ctx.dayOf(ctx.now());
  const live = (w: Writeoff) => w.voided_at === null;
  const spisatOf = (day: string, id: string) =>
    writeoffs.filter((w) => live(w) && w.day === day && w.menu_item_id === id).reduce((n, w) => n + w.qty, 0);

  /** cook → own station (none → 403), manager / director → the asked one or every station; others 403. */
  const scope = (staff: Staff, asked: string | undefined): string | null => {
    if (staff.role === 'cook') {
      if (!staff.station) ctx.fail(403, 'forbidden', 'Sizga stansiya biriktirilmagan');
      if (asked && asked !== staff.station) ctx.fail(403, 'forbidden', `Bu «${asked}» stansiyasi, sizniki «${staff.station}»`);
      return staff.station ?? null;
    }
    if (!BOSSES.includes(staff.role)) ctx.fail(403, 'forbidden', 'Bu amal sizga ruxsat etilmagan');
    return asked || null;
  };

  const dishDay = (day: string, item: MenuItem): DishDay | null => {
    const start = ctx.startOf(day, item.id);
    if (start === null) return null;
    const toTables = ctx.toTables(day, item.id);
    const takeaway = ctx.takeaway(day, item.id);
    const spisat = spisatOf(day, item.id);
    const otkaz = ctx.otkaz(day, item.id);
    const qoldi = start - toTables - takeaway - spisat - otkaz;
    return {
      menu_item_id: item.id, name_uz: item.name_uz, carried_in: 0, zagotovka: start, adjusted: 0, jami: start, to_tables: toTables,
      takeaway, sotildi: toTables + takeaway, spisat, given_away: spisat, qoldi, carried_out: 0, hisobsiz: Math.max(qoldi, 0), otkaz,
    };
  };
  const stationDay = (day: string, station: string): StationDay => {
    const items = ctx
      .dishes()
      .filter((i) => i.station === station)
      .map((i) => dishDay(day, i))
      .filter((d): d is DishDay => d !== null);
    const open = day === today();
    return {
      day, station, status: open ? 'open' : 'past', final: !open, closed_at: null, closed_by: null,
      spisat: items.reduce((n, i) => n + i.spisat, 0), hisobsiz: items.reduce((n, i) => n + i.hisobsiz, 0), items,
    };
  };
  const trackedStations = (day: string) => [...new Set(ctx.dishes().filter((i) => ctx.startOf(day, i.id) !== null).map((i) => i.station))];

  const days = (staff: Staff, query: Query) => {
    const station = scope(staff, query.station);
    const to = query.to || today();
    if (!isDay(to)) ctx.fail(400, 'bad_request', 'Sana notoʻgʻri');
    const from = query.from || shift(to, -6);
    if (!isDay(from) || from > to) ctx.fail(400, 'bad_request', 'Sana notoʻgʻri');
    const count = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;
    if (count > 62) ctx.fail(400, 'bad_request', 'Koʻpi bilan 62 kun');
    const list = Array.from({ length: count }, (_, i) => shift(to, -i)).flatMap((day) =>
      (station ? [station] : trackedStations(day)).map((s) => stationDay(day, s)),
    );
    return { from, to, days: list };
  };

  const changed = (w: Writeoff) => {
    ctx.emit('stock.spisat', { id: w.id, day: w.day, menu_item_id: w.menu_item_id, station: w.station });
    if (w.day === today()) ctx.stockChanged(w.day, w.menu_item_id);
  };

  const write = (staff: Staff, body: Body) => {
    const id = body.menu_item_id ?? body.dish_id;
    const item = ctx.dishes().find((i) => i.id === id) ?? ctx.fail(404, 'not_found', 'Taom topilmadi');
    scope(staff, item.station);
    const ref = text(body.client_ref);
    if (ref && !/^[A-Za-z0-9_-]{1,64}$/.test(ref)) ctx.fail(400, 'bad_request', 'client_ref: 1–64 belgi (harf, raqam, - _)');
    const seen = ref ? writeoffs.find((w) => w.id === ref) : undefined;
    if (seen) return { writeoff: seen, item: dishDay(seen.day, item) };
    const now = today();
    const day = body.day === undefined ? now : body.day;
    if (!isDay(day)) ctx.fail(400, 'bad_request', 'Sana notoʻgʻri');
    if (day > now) ctx.fail(400, 'bad_request', 'Ertangi kunga spisat yoʻq');
    const oldest = BOSSES.includes(staff.role) ? shift(now, -1) : now;
    if (day < oldest) ctx.fail(409, 'too_old', BOSSES.includes(staff.role) ? 'Faqat bugun yoki kecha' : 'Oshpaz faqat bugungi kunni spisat qiladi');
    const reason = text(body.reason);
    if (reason.length > 200) ctx.fail(400, 'bad_request', 'Sabab ≤ 200 belgi');
    const line = dishDay(day, item) ?? ctx.fail(409, 'not_tracked', `«${item.name_uz}» bu kun hisobda emas`);
    if (line.qoldi <= 0) ctx.fail(409, 'nothing_left', `«${item.name_uz}»: qolgan porsiya yoʻq`);
    const qty = body.qty === undefined || body.qty === null ? line.qoldi : body.qty;
    if (typeof qty !== 'number' || !Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) ctx.fail(400, 'bad_request', `Soni 1–${MAX_QTY}`);
    if (qty > line.qoldi) ctx.fail(409, 'too_many', `«${item.name_uz}»: qoldi ${line.qoldi} ta, ${qty} ta spisat qilib boʻlmaydi`);
    const writeoff: Writeoff = {
      id: ref || ctx.newId('so'), day, menu_item_id: item.id, name_uz: item.name_uz, station: item.station, qty,
      reason: reason || null, staff_id: staff.id, staff_name: staff.name, created_at: ctx.iso(), voided_at: null, voided_by: null, void_reason: null,
    };
    writeoffs = [...writeoffs, writeoff];
    changed(writeoff);
    return { writeoff, item: dishDay(day, item) };
  };

  const list = (staff: Staff, query: Query) => {
    const station = scope(staff, query.station);
    const day = query.day || today();
    if (!isDay(day)) ctx.fail(400, 'bad_request', 'Sana notoʻgʻri');
    return { day, items: writeoffs.filter((w) => w.day === day && (!station || w.station === station)) };
  };

  const cancel = (staff: Staff, id: string, body: Body) => {
    if (!BOSSES.includes(staff.role)) ctx.fail(403, 'forbidden', 'Spisatni menejer yoki direktor bekor qiladi');
    const reason = text(body.reason);
    if (!reason) ctx.fail(400, 'reason_required', 'Sababini yozing');
    const found = writeoffs.find((w) => w.id === id) ?? ctx.fail(404, 'not_found', 'Spisat topilmadi');
    if (!live(found)) return { writeoff: found };
    const voided: Writeoff = { ...found, voided_at: ctx.iso(), voided_by: staff.name, void_reason: reason.slice(0, 200) };
    writeoffs = writeoffs.map((w) => (w.id === id ? voided : w));
    changed(voided);
    return { writeoff: voided };
  };

  /** The director's report lines for a day: every write-off (cancelled too) and per station what nobody wrote off. */
  const report = (day: string): Pick<DailyReport, 'spisat' | 'unaccounted'> => {
    const items = writeoffs.filter((w) => w.day === day);
    const stations = trackedStations(day).map((s) => stationDay(day, s));
    return {
      spisat: { total: items.filter(live).reduce((n, w) => n + w.qty, 0), items },
      unaccounted: {
        final: day !== today(),
        total: stations.reduce((n, s) => n + s.hisobsiz, 0),
        stations: stations.map((s) => ({ station: s.station, spisat: s.spisat, hisobsiz: s.hisobsiz })),
      },
    };
  };

  return {
    spisatOf,
    report,
    match(method: string, path: string): Handler | null {
      if (method === 'GET' && path === '/v1/station-days') return days;
      if (method === 'GET' && path === '/v1/station-stock/spisat') return list;
      if (method === 'POST' && path === '/v1/station-stock/spisat') return (staff, _query, body) => write(staff, body);
      const voided = /^\/v1\/station-stock\/spisat\/([^/]+)\/void$/.exec(path);
      if (method === 'POST' && voided) return (staff, _query, body) => cancel(staff, decodeURIComponent(voided[1] ?? ''), body);
      return null;
    },
  };
}

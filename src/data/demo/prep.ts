/**
 * Demo «Zagotovka» (kassa 0.1.7): the product list (what the manager bought at zakupka), today's batches, a dish's last
 * batch (the form's template) and recording one, whose pieces go to today's «bor son» through the engine. Like the
 * kassa: a cook, the manager and the director only; money keys only for the manager and the director; a cook's price
 * is 400; a known product keeps its unit; an unknown name becomes a product (the app itself only sends list items).
 * Also «Zakupka» (kassa 0.1.11): the manager's purchases of today, each the product's new `last_price`; void same day.
 */
import type { Batch, BatchLine, ChangeEvent, OmborItem, Product, Purchase, StockItem, Staff } from '../contract';

export type PrepContext = {
  now: () => number;
  iso: (ms?: number) => string;
  dayOf: (ms: number) => string;
  newId: (prefix: string) => string;
  emit: (type: ChangeEvent['type'], data: unknown) => void;
  fail: (status: number, code: string, message: string) => never;
  /** Adds pieces to today's «bor son» of a dish (a cook only on their own station) → the dish name and its stock row. */
  addPieces: (staff: Staff, menuItemId: unknown, pieces: number) => { name: string; stock: StockItem };
  /** Today's stock row of a dish, unchanged (a repeated `client_ref` answers with it). */
  stockOf: (menuItemId: string) => StockItem;
  /** The dish's station (404 for an unknown dish). */
  stationOf: (menuItemId: unknown) => string;
};
type Query = Record<string, string>;
type Body = Record<string, unknown>;
type Handler = (staff: Staff, query: Query, body: Body) => unknown;
type Line = { name: string; unit: string; qty_milli: number; price: number };
type Stored = Omit<Batch, 'lines'> & { client_ref: string; lines: Line[] };

const UNITS = ['kg', 'l', 'dona', "bog'", 'pachka', 'qop', 'quti'];
const MAX_PIECES = 100_000;
const MAX_MILLI = 1_000_000_000;
const DAY = 86_400_000;
const PREP_ROLES = ['cook', 'manager', 'admin'];
/** Kassa 0.1.13: only these stations make ahead; a salat or bar dish has no zagotovka (409 `no_zagotovka`). */
const ZAGOTOVKA = ['oshxona', 'kabob', 'tandir'];
const MONEY_ROLES = ['manager', 'admin'];

const key = (name: string) => name.trim().split(/\s+/).join(' ').toLowerCase().replace(/[ʻ’‘`ʼ]/g, "'");
const isCount = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const lineCost = (qtyMilli: number, unitPrice: number) => Math.floor((qtyMilli * unitPrice + 500) / 1000);
/** 500 → «0,5», 4000 → «4» (as the kassa writes «zakupka yozilmagan: -0,5 kg»). */
const milliText = (milli: number) => {
  const frac = String(milli % 1000).padStart(3, '0').replace(/0+$/, '');
  return frac ? `${Math.floor(milli / 1000)},${frac}` : String(Math.floor(milli / 1000));
};
const unitPriceOf = (total: number, qtyMilli: number) => Math.floor((total * 1000 + Math.floor(qtyMilli / 2)) / qtyMilli);

export function createPrep(ctx: PrepContext) {
  let products: (Product & { last_price: number })[] = [
    { id: 'pr-1', name: 'Mol goʻshti', unit: 'kg', last_price: 95_000 },
    { id: 'pr-2', name: 'Qoʻy goʻshti', unit: 'kg', last_price: 110_000 },
    { id: 'pr-3', name: 'Jigar', unit: 'kg', last_price: 60_000 },
    { id: 'pr-4', name: 'Dumba yogʻi', unit: 'kg', last_price: 70_000 },
    { id: 'pr-5', name: 'Tovuq', unit: 'kg', last_price: 38_000 },
    { id: 'pr-6', name: 'Piyoz', unit: 'kg', last_price: 6_000 },
    { id: 'pr-7', name: 'Un', unit: 'qop', last_price: 210_000 },
    { id: 'pr-8', name: 'Tuxum', unit: 'dona', last_price: 1_500 },
    { id: 'pr-9', name: 'Ziravorlar', unit: 'pachka', last_price: 8_000 },
    { id: 'pr-10', name: 'Koʻkat', unit: "bog'", last_price: 3_000 },
    { id: 'pr-11', name: 'Kartoshka', unit: 'kg', last_price: 7_000 },
  ];
  // Yesterday's Jigar kabob batch: the form for that dish opens prefilled, as on a kassa in use.
  const yesterday = ctx.now() - DAY;
  let batches: Stored[] = [
    {
      id: 'ba-seed', day: ctx.dayOf(yesterday), menu_item_id: 'mi-jigar', name: 'Jigar kabob', pieces: 40, note: '',
      staff_name: 'Jasur (shashlikchi)', created_at: ctx.iso(yesterday), client_ref: 'seed',
      lines: [
        { name: 'Jigar', unit: 'kg', qty_milli: 6_000, price: 60_000 },
        { name: 'Dumba yogʻi', unit: 'kg', qty_milli: 1_000, price: 70_000 },
        { name: 'Piyoz', unit: 'kg', qty_milli: 1_500, price: 6_000 },
      ],
    },
  ];

  const allow = (staff: Staff) => {
    if (!PREP_ROLES.includes(staff.role)) ctx.fail(403, 'forbidden', 'Bu amal sizga ruxsat etilmagan');
  };
  const money = (staff: Staff) => MONEY_ROLES.includes(staff.role);
  const lineView = (staff: Staff, l: Line): BatchLine =>
    money(staff) ? { name: l.name, unit: l.unit, qty_milli: l.qty_milli, unit_price: l.price } : { name: l.name, unit: l.unit, qty_milli: l.qty_milli };
  const view = (staff: Staff, b: Stored): Batch => {
    const base = { id: b.id, day: b.day, menu_item_id: b.menu_item_id, name: b.name, pieces: b.pieces, note: b.note, staff_name: b.staff_name, created_at: b.created_at, lines: b.lines.map((l) => lineView(staff, l)) };
    if (!money(staff)) return base;
    const total = b.lines.reduce((sum, l) => sum + Math.round((l.qty_milli * l.price) / 1000), 0);
    return { ...base, ingredients_cost: total, labour: 0, other_cost: 0, total_cost: total, unit_cost: Math.round(total / b.pieces), unpriced: b.lines.filter((l) => l.price === 0).map((l) => l.name) };
  };

  const list = (staff: Staff) => {
    allow(staff);
    return { items: products.map((p) => (money(staff) ? p : { id: p.id, name: p.name, unit: p.unit })) };
  };
  const today = (staff: Staff, query: Query) => {
    allow(staff);
    const day = query.day || ctx.dayOf(ctx.now());
    return { day, batches: batches.filter((b) => b.day === day).map((b) => view(staff, b)) };
  };
  const template = (staff: Staff, query: Query) => {
    allow(staff);
    const last = batches.find((b) => b.menu_item_id === query.menu_item_id);
    if (!last) return { template: null };
    return { template: { menu_item_id: last.menu_item_id, name: last.name, pieces: last.pieces, lines: last.lines.map((l) => lineView(staff, l)) } };
  };

  /** One product line → the stored line; a new name becomes a product with that unit (the kassa does the same). */
  const toLine = (staff: Staff, raw: unknown): Line => {
    const l = typeof raw === 'object' && raw !== null ? (raw as Body) : {};
    const name = typeof l.name === 'string' ? l.name.trim().split(/\s+/).join(' ') : '';
    const unit = typeof l.unit === 'string' ? l.unit : '';
    if (!name) ctx.fail(400, 'bad_request', 'Mahsulot nomi kerak');
    if (!UNITS.includes(unit)) ctx.fail(400, 'bad_request', `«${name}»: birlik notoʻgʻri`);
    if (!isCount(l.qty_milli, 1, MAX_MILLI)) ctx.fail(400, 'bad_request', `«${name}»: miqdor notoʻgʻri`);
    if (l.unit_price != null && !money(staff)) ctx.fail(400, 'price_not_allowed', 'Narxni menejer yoki direktor kiritadi');
    if (l.unit_price != null && !isCount(l.unit_price, 0, MAX_MILLI)) ctx.fail(400, 'bad_request', `«${name}»: narx notoʻgʻri`);
    const known = products.find((p) => key(p.name) === key(name));
    if (known && known.unit !== unit) ctx.fail(400, 'bad_request', `«${known.name}» ${known.unit} da yuritiladi, ${unit} emas`);
    const product = known ?? { id: ctx.newId('pr'), name, unit, last_price: 0 };
    if (!known) products = [...products, product];
    return { name: product.name, unit, qty_milli: l.qty_milli as number, price: typeof l.unit_price === 'number' ? l.unit_price : product.last_price };
  };

  const record = (staff: Staff, body: Body) => {
    allow(staff);
    const ref = typeof body.client_ref === 'string' ? body.client_ref.trim() : '';
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(ref)) ctx.fail(400, 'bad_request', 'client_ref: 1–64 belgi (harf, raqam, - _)');
    const seen = batches.find((b) => b.client_ref === ref);
    if (seen) return { batch: view(staff, seen), stock: ctx.stockOf(seen.menu_item_id) };
    if (!isCount(body.pieces, 1, MAX_PIECES)) ctx.fail(400, 'bad_request', `Soni 1–${MAX_PIECES}`);
    const raw = Array.isArray(body.lines) ? body.lines : [];
    if (raw.length === 0) ctx.fail(400, 'bad_request', 'Kamida bitta mahsulot kiriting');
    const station = ctx.stationOf(body.menu_item_id);
    if (!ZAGOTOVKA.includes(station)) ctx.fail(409, 'no_zagotovka', 'Salat va bar taomlariga zagotovka yozilmaydi');
    const lines = raw.map((l) => toLine(staff, l));
    const { name, stock } = ctx.addPieces(staff, body.menu_item_id, body.pieces as number);
    const batch: Stored = {
      id: ctx.newId('ba'), day: ctx.dayOf(ctx.now()), menu_item_id: String(body.menu_item_id), name, pieces: body.pieces as number,
      note: typeof body.note === 'string' ? body.note : '', staff_name: staff.name, created_at: ctx.iso(), client_ref: ref, lines,
    };
    batches = [batch, ...batches];
    ctx.emit('inventory.updated', { menu_item_id: batch.menu_item_id });
    return { batch: view(staff, batch), stock };
  };

  // «Zakupka»: this morning's two market purchases, as a demo manager would have entered them.
  const morning = ctx.now() - 3 * 3_600_000;
  let purchases: Purchase[] = [
    { id: 'pu-seed-2', day: ctx.dayOf(ctx.now()), stock_item_id: 'pr-6', name: 'Piyoz', unit: 'kg', qty_milli: 20_000, unit_price: 6_000, total: 120_000, note: 'Sotuvchi: Karim aka', staff_name: 'Sardor (menejer)', created_at: ctx.iso(morning + 600_000), voided: false },
    { id: 'pu-seed-1', day: ctx.dayOf(ctx.now()), stock_item_id: 'pr-1', name: 'Mol goʻshti', unit: 'kg', qty_milli: 12_000, unit_price: 95_000, total: 1_140_000, note: 'Sotuvchi: Ali aka · Chorsu', staff_name: 'Sardor (menejer)', created_at: ctx.iso(morning), voided: false },
  ];
  const buyer = (staff: Staff) => {
    if (!MONEY_ROLES.includes(staff.role)) ctx.fail(403, 'forbidden', 'Bu amal sizga ruxsat etilmagan');
  };
  const todayPurchases = (staff: Staff) => {
    buyer(staff);
    const day = ctx.dayOf(ctx.now());
    const rows = purchases.filter((p) => p.day === day);
    return { date: day, purchases: rows, total: rows.filter((p) => !p.voided).reduce((sum, p) => sum + p.total, 0) };
  };
  const productFor = (body: Body): Product & { last_price: number } => {
    const byId = typeof body.stock_item_id === 'string';
    const byName = body.name !== undefined || body.unit !== undefined;
    if (byId === byName) ctx.fail(400, 'bad_request', 'Mahsulot: stock_item_id yoki name + unit');
    if (byId) return products.find((p) => p.id === body.stock_item_id) ?? ctx.fail(404, 'not_found', 'Mahsulot topilmadi');
    const name = text(body.name).split(/\s+/).join(' ');
    const unit = text(body.unit);
    if (name.length < 1 || name.length > 80) ctx.fail(400, 'bad_request', 'Nomi 1–80 belgi');
    if (!UNITS.includes(unit)) ctx.fail(400, 'bad_request', `«${name}»: birlik notoʻgʻri`);
    const known = products.find((p) => key(p.name) === key(name));
    if (known && known.unit !== unit) ctx.fail(400, 'bad_request', `«${known.name}» ${known.unit} da yuritiladi, ${unit} emas`);
    return known ?? { id: ctx.newId('pr'), name, unit, last_price: 0 };
  };
  const buy = (staff: Staff, body: Body) => {
    buyer(staff);
    const ref = text(body.client_ref);
    if (ref && !/^[A-Za-z0-9_-]{1,64}$/.test(ref)) ctx.fail(400, 'bad_request', 'client_ref: 1–64 belgi (harf, raqam, - _)');
    const seen = ref ? purchases.find((p) => p.id === ref) : undefined;
    if (seen) return { purchase: seen };
    const product = productFor(body);
    if (!isCount(body.qty_milli, 1, MAX_MILLI)) ctx.fail(400, 'bad_request', 'Miqdor notoʻgʻri');
    const qty = body.qty_milli as number;
    const hasUnit = body.unit_price !== undefined;
    if (hasUnit === (body.total !== undefined)) ctx.fail(400, 'bad_request', 'Narx: unit_price yoki total');
    const price = hasUnit ? body.unit_price : body.total;
    if (!isCount(price, 1, MAX_MILLI)) ctx.fail(400, 'bad_request', 'Narx 1 soʻmdan');
    const unitPrice = hasUnit ? (price as number) : unitPriceOf(price as number, qty);
    if (unitPrice < 1) ctx.fail(400, 'bad_request', 'Birlik narxi 1 soʻmdan kam');
    const supplier = text(body.supplier);
    const note = text(body.note);
    if (supplier.length > 80 || note.length > 300) ctx.fail(400, 'bad_request', 'Sotuvchi ≤ 80, izoh ≤ 300 belgi');
    const saved: Purchase = {
      id: ref || ctx.newId('pu'), day: ctx.dayOf(ctx.now()), stock_item_id: product.id, name: product.name, unit: product.unit,
      qty_milli: qty, unit_price: unitPrice, total: hasUnit ? lineCost(qty, unitPrice) : (price as number),
      note: [supplier ? `Sotuvchi: ${supplier}` : '', note].filter(Boolean).join(' · '), staff_name: staff.name, created_at: ctx.iso(), voided: false,
    };
    products = [...products.filter((p) => p.id !== product.id), { ...product, last_price: unitPrice }];
    purchases = [saved, ...purchases];
    ctx.emit('inventory.updated', { purchase_id: saved.id });
    return { purchase: saved };
  };
  const cancel = (staff: Staff, id: string, body: Body) => {
    buyer(staff);
    const found = purchases.find((p) => p.id === id) ?? ctx.fail(404, 'not_found', 'Xarid topilmadi');
    if (!text(body.reason)) ctx.fail(400, 'reason_required', 'Sababini yozing');
    if (text(body.reason).length > 200) ctx.fail(400, 'bad_request', 'Sabab ≤ 200 belgi');
    if (found.voided) return { purchase: found };
    if (found.day !== ctx.dayOf(ctx.now())) ctx.fail(409, 'not_today', 'Faqat bugungi xarid bekor qilinadi');
    const voided = { ...found, voided: true };
    purchases = purchases.map((p) => (p.id === id ? voided : p));
    ctx.emit('inventory.updated', { purchase_id: id });
    return { purchase: voided };
  };

  // «Ombor» (kassa 0.1.13): qoldiq = zakupka − zagotovka lines − raw spisat + count corrections, from `since` (the kassa
  // first ran 0.1.13; here four hours ago, so this morning's purchases are in it). Kartoshka was counted at the start.
  const since = ctx.now() - 4 * 3_600_000;
  type Count = { stock_item_id: string; qty_milli: number; diff_milli: number; at: string; by: string };
  type RawOff = { id: string; stock_item_id: string; name: string; unit: string; qty_milli: number; reason: string | null; staff_name: string; created_at: string; voided_at: string | null; voided_by: string | null; void_reason: string | null };
  let counts: Count[] = [{ stock_item_id: 'pr-11', qty_milli: 15_000, diff_milli: 15_000, at: ctx.iso(since + 300_000), by: 'Sardor (menejer)' }];
  let rawOffs: RawOff[] = [];
  const after = (iso: string) => Date.parse(iso) >= since;
  const omborOf = (p: Product & { last_price: number }): OmborItem => {
    const bought = purchases.filter((x) => !x.voided && x.stock_item_id === p.id && after(x.created_at)).reduce((n, x) => n + x.qty_milli, 0);
    const used = batches.filter((b) => after(b.created_at)).flatMap((b) => b.lines).filter((l) => key(l.name) === key(p.name)).reduce((n, l) => n + l.qty_milli, 0);
    const written = rawOffs.filter((w) => w.stock_item_id === p.id && w.voided_at === null).reduce((n, w) => n + w.qty_milli, 0);
    const corrected = counts.filter((c) => c.stock_item_id === p.id).reduce((n, c) => n + c.diff_milli, 0);
    const qoldiq = bought - used - written + corrected;
    const last = counts.filter((c) => c.stock_item_id === p.id).at(-1);
    const price = p.last_price > 0 ? p.last_price : null;
    return {
      id: p.id, name: p.name, unit: p.unit, bought_milli: bought, used_milli: used, written_off_milli: written, corrected_milli: corrected,
      qoldiq_milli: qoldiq, short: qoldiq < 0 ? `zakupka yozilmagan: -${milliText(-qoldiq)} ${p.unit}` : null,
      last_count: last ? { qty_milli: last.qty_milli, diff_milli: last.diff_milli, at: last.at, by: last.by } : null,
      last_price: price, value: qoldiq > 0 && price ? lineCost(qoldiq, price) : 0,
    };
  };
  const productById = (id: string) => products.find((p) => p.id === id) ?? ctx.fail(404, 'not_found', 'Mahsulot topilmadi');
  const ombor = (staff: Staff) => {
    buyer(staff);
    const items = [...products].sort((a, b) => a.name.localeCompare(b.name)).map(omborOf);
    return { since: ctx.iso(since), value: items.reduce((n, i) => n + i.value, 0), items };
  };
  const count = (staff: Staff, id: string, body: Body) => {
    buyer(staff);
    const product = productById(id);
    if (!isCount(body.qty_milli, 0, MAX_MILLI)) ctx.fail(400, 'bad_request', 'Miqdor notoʻgʻri');
    if (text(body.note).length > 200) ctx.fail(400, 'bad_request', 'Izoh ≤ 200 belgi');
    const diff = (body.qty_milli as number) - omborOf(product).qoldiq_milli;
    counts = [...counts, { stock_item_id: id, qty_milli: body.qty_milli as number, diff_milli: diff, at: ctx.iso(), by: staff.name }];
    ctx.emit('ombor.updated', { stock_item_id: id });
    return { item: omborOf(product) };
  };
  const writeOffRaw = (staff: Staff, id: string, body: Body) => {
    buyer(staff);
    const product = productById(id);
    if (!isCount(body.qty_milli, 1, MAX_MILLI)) ctx.fail(400, 'bad_request', 'Miqdor notoʻgʻri');
    const reason = text(body.reason);
    if (reason.length > 200) ctx.fail(400, 'bad_request', 'Sabab ≤ 200 belgi');
    const writeoff: RawOff = {
      id: ctx.newId('os'), stock_item_id: id, name: product.name, unit: product.unit, qty_milli: body.qty_milli as number, reason: reason || null,
      staff_name: staff.name, created_at: ctx.iso(), voided_at: null, voided_by: null, void_reason: null,
    };
    rawOffs = [...rawOffs, writeoff];
    ctx.emit('ombor.updated', { stock_item_id: id });
    return { writeoff, item: omborOf(product) };
  };
  const voidRaw = (staff: Staff, id: string, body: Body) => {
    buyer(staff);
    if (!text(body.reason)) ctx.fail(400, 'reason_required', 'Sababini yozing');
    const found = rawOffs.find((w) => w.id === id) ?? ctx.fail(404, 'not_found', 'Spisat topilmadi');
    if (found.voided_at !== null) return { writeoff: found };
    const voided = { ...found, voided_at: ctx.iso(), voided_by: staff.name, void_reason: text(body.reason).slice(0, 200) };
    rawOffs = rawOffs.map((w) => (w.id === id ? voided : w));
    ctx.emit('ombor.updated', { stock_item_id: found.stock_item_id });
    return { writeoff: voided };
  };

  /** The handler for a request this module serves, or null (the engine answers it, or says 404). */
  return {
    match(method: string, path: string): Handler | null {
      if (method === 'GET' && path === '/v1/purchases') return (staff) => todayPurchases(staff);
      if (method === 'POST' && path === '/v1/purchases') return (staff, _query, body) => buy(staff, body);
      const voided = /^\/v1\/purchases\/([^/]+)\/void$/.exec(path);
      if (method === 'POST' && voided) return (staff, _query, body) => cancel(staff, decodeURIComponent(voided[1] ?? ''), body);
      if (method === 'GET' && path === '/v1/stock-items') return (staff) => list(staff);
      if (method === 'GET' && path === '/v1/ombor') return (staff) => ombor(staff);
      const omborVoid = /^\/v1\/ombor\/spisat\/([^/]+)\/void$/.exec(path);
      if (method === 'POST' && omborVoid) return (staff, _query, body) => voidRaw(staff, decodeURIComponent(omborVoid[1] ?? ''), body);
      const omborAction = /^\/v1\/ombor\/([^/]+)\/(count|spisat)$/.exec(path);
      if (method === 'POST' && omborAction) {
        const id = decodeURIComponent(omborAction[1] ?? '');
        return (staff, _query, body) => (omborAction[2] === 'count' ? count(staff, id, body) : writeOffRaw(staff, id, body));
      }
      if (method === 'GET' && path === '/v1/batches') return today;
      if (method === 'GET' && path === '/v1/batches/template') return template;
      if (method === 'POST' && path === '/v1/batches') return (staff, _query, body) => record(staff, body);
      return null;
    },
  };
}

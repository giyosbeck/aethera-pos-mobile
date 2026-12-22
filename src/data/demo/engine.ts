/**
 * In-memory fake of the Aethera POS LAN API v1 (~/giyos/projects/aethera-pos/contract/api-v1.md): the in-app demo
 * restaurant and scripts/mock-server.mjs both answer through it. Erasable TypeScript, no runtime imports and no
 * Node/Web-only APIs (URL, URLSearchParams, crypto) so the same file runs in Hermes and in Node's type stripping.
 */
import type {
  ChangeEvent,
  DailyReportResponse,
  HttpRequest,
  HttpResponse,
  ItemEventData,
  ItemStatus,
  Menu,
  MenuItem,
  Order,
  OrderItem,
  Portion,
  QueueItem,
  Role,
  Sale,
  SaleLine,
  Staff,
  Station,
  StockItem,
  Zone,
} from '../contract';
import { createFloor } from './floor.ts';
import { createPeople, type Person } from './people.ts';
import { createPrep } from './prep.ts';
import { createBron } from './bron.ts';
import { createSpisat } from './spisat.ts';
import { createOversight } from './oversight.ts';
import { demoImage, menuDeviceOnly } from './menu-board.ts';

export type Engine = { handle(req: HttpRequest): HttpResponse };
export const DEMO_PAIRING_CODE = '123456';
export const DEMO_PINS = {
  waiter: '1111', waiter2: '1112', cook: '2222', salad: '2223', somsa: '2224', kabob: '2225', manager: '3333', admin: '9999',
} as const;

const VERSION = '0.1.0-demo';
const RESTAURANT = 'Demo restoran';
const MINUTE = 60000;
const TOKEN_TTL_MS = 16 * 60 * MINUTE;
const PIN_WINDOW_MS = 5 * MINUTE;
const PIN_MAX_FAILS = 5;
const READY_VISIBLE_MS = 10 * MINUTE;
const SERVICE_PCT = 10;
const MAX_EVENTS_PER_POLL = 200;
const MAX_PIECES = 100_000;
const KEEP_EVENTS = 5000;
const STATIONS: readonly Station[] = ['oshxona', 'salat', 'kabob', 'tandir', 'bar'];
const TARGET_MIN: Record<Station, number> = { bar: 5, salat: 10, tandir: 10, kabob: 15, oshxona: 20 };
const STATION_NAMES: Record<Station, [uz: string, ru: string]> = {
  oshxona: ['Oshxona (oshpaz)', 'Кухня (повар)'], salat: ['Salat (salatchi)', 'Салаты (салатчица)'],
  kabob: ['Kabob (shashlikchi)', 'Шашлык (шашлычник)'], tandir: ['Tandir (somsachi)', 'Тандыр (самсачи)'], bar: ['Bar', 'Бар'],
};

// ---------- seed data: restaurant "Namuna" ----------

type ItemSeed = [id: string, nameUz: string, nameRu: string, portions: readonly [label: string, price: number][]];
type CategorySeed = { id: string; uz: string; ru: string; station: Station; items: ItemSeed[] };

const PORTIONS_FULL_HALF = (full: number, half: number): readonly [string, number][] => [
  ['1 porsiya', full],
  ['0.5 porsiya', half],
];

const MENU_SEED: CategorySeed[] = [
  { id: 'cat-1', uz: 'Birinchi taomlar', ru: 'Первые блюда', station: 'oshxona', items: [
    ['mi-shorva', "Shoʻrva", 'Шурпа', PORTIONS_FULL_HALF(35000, 20000)],
    ['mi-mastava', 'Mastava', 'Мастава', PORTIONS_FULL_HALF(30000, 17000)],
    ['mi-lagmon', "Lagʻmon", 'Лагман', PORTIONS_FULL_HALF(38000, 22000)],
  ] },
  { id: 'cat-2', uz: 'Ikkinchi taomlar', ru: 'Вторые блюда', station: 'oshxona', items: [
    ['mi-osh', 'Osh', 'Плов', PORTIONS_FULL_HALF(45000, 25000)],
    ['mi-qozon-kabob', 'Qozon kabob', 'Казан-кебаб', [['1 porsiya', 65000]]],
    ['mi-manti', 'Manti', 'Манты', [['1 porsiya (5 dona)', 35000]]],
    ['mi-dimlama', "Qoʻy goʻshti dimlama", 'Димлама из баранины', [['1 porsiya', 50000]]],
  ] },
  { id: 'cat-3', uz: 'Kaboblar', ru: 'Шашлыки', station: 'kabob', items: [
    ['mi-jigar', 'Jigar kabob', 'Шашлык из печени', [['1 six', 18000]]],
    ['mi-qiyma', 'Qiyma kabob', 'Люля-кебаб', [['1 six', 18000]]],
    ['mi-tovuq', 'Tovuq kabob', 'Шашлык из курицы', [['1 six', 16000]]],
    ['mi-qoy-kabob', "Qoʻy goʻshti kabob", 'Шашлык из баранины', [['1 six', 22000]]],
  ] },
  { id: 'cat-4', uz: 'Tandir', ru: 'Тандыр', station: 'tandir', items: [
    ['mi-non', 'Tandir non', 'Тандыр-нон', [['1 dona', 5000]]],
    ['mi-tandir-gosht', "Tandir goʻsht", 'Тандыр-гушт', PORTIONS_FULL_HALF(70000, 38000)],
    ['mi-samsa', 'Somsa', 'Самса', [['1 dona', 9000]]],
  ] },
  { id: 'cat-5', uz: 'Salatlar', ru: 'Салаты', station: 'salat', items: [
    ['mi-achchiq', 'Achchiq-chuchuk', 'Аччик-чучук', [['1 porsiya', 15000]]],
    ['mi-sezar', 'Sezar', 'Цезарь', [['1 porsiya', 32000]]],
  ] },
  { id: 'cat-6', uz: 'Ichimliklar', ru: 'Напитки', station: 'bar', items: [
    ['mi-kok-choy', "Koʻk choy", 'Зелёный чай', [['1 choynak', 8000]]],
    ['mi-qora-choy', 'Qora choy', 'Чёрный чай', [['1 choynak', 8000]]],
    ['mi-limon-choy', 'Limonli choy', 'Чай с лимоном', [['1 choynak', 12000]]],
    ['mi-cola', 'Coca-Cola 1 l', 'Кока-Кола 1 л', [['1 dona', 15000]]],
  ] },
];

function buildMenu(): Menu {
  const categories = MENU_SEED.map((cat, index) => ({
    id: cat.id,
    name_uz: cat.uz,
    name_ru: cat.ru,
    sort: index + 1,
    items: cat.items.map(([id, nameUz, nameRu, portions]): MenuItem => ({
      id,
      name_uz: nameUz,
      name_ru: nameRu,
      station: cat.station,
      target_min: TARGET_MIN[cat.station],
      active: true,
      stopped: false,
      portions: portions.map(([label, price], i): Portion => ({ id: `${id}-p${i + 1}`, label, price })),
      image: demoImage(id),
    })),
  }));
  return { version: 1, categories };
}

type StaffRecord = Staff & { pin: string };
const STAFF: readonly StaffRecord[] = [
  { id: 'stf-1', name: 'Aziz', role: 'waiter', pin: DEMO_PINS.waiter },
  { id: 'stf-2', name: 'Dilshod', role: 'waiter', pin: DEMO_PINS.waiter2 },
  { id: 'stf-3', name: 'Rustam (oshpaz)', role: 'cook', pin: DEMO_PINS.cook },
  { id: 'stf-5', name: 'Malika (salatchi)', role: 'cook', station: 'salat', pin: DEMO_PINS.salad },
  { id: 'stf-7', name: 'Botir (somsachi)', role: 'cook', station: 'tandir', pin: DEMO_PINS.somsa },
  { id: 'stf-8', name: 'Jasur (shashlikchi)', role: 'cook', station: 'kabob', pin: DEMO_PINS.kabob },
  { id: 'stf-6', name: 'Sardor (menejer)', role: 'manager', pin: DEMO_PINS.manager },
  { id: 'stf-4', name: 'Admin', role: 'admin', pin: DEMO_PINS.admin },
];

type TableRecord = { id: string; name: string; seats: number; zone_id: string };
const ZONES = [
  { id: 'zone-1', name: 'Asosiy zal', sort: 1 },
  { id: 'zone-2', name: 'Ayvon', sort: 2 },
  { id: 'zone-3', name: 'VIP', sort: 3 },
];
const TABLES: readonly TableRecord[] = [
  ...['1', '2', '3', '4', '5', '6', '7', '8'].map((n) => ({ id: `tbl-${n}`, name: n, seats: 4, zone_id: 'zone-1' })),
  ...['A1', 'A2', 'A3', 'A4'].map((n) => ({ id: `tbl-${n.toLowerCase()}`, name: n, seats: 6, zone_id: 'zone-2' })),
  { id: 'tbl-vip1', name: 'VIP 1', seats: 10, zone_id: 'zone-3' },
  { id: 'tbl-vip2', name: 'VIP 2', seats: 10, zone_id: 'zone-3' },
];

// ---------- state ----------

type Device = { id: string; token: string; name: string; kind: string; created_at: string };
type Session = { token: string; staff: Staff; device_id: string; expires_at: number };
type State = {
  menu: Menu;
  devices: Device[];
  sessions: Session[];
  pinFails: { device_id: string; at: number }[];
  orders: Order[];
  refs: string[];
  /** Station sales (kassa 0.1.5): today's «bor son» per dish, takeaway sales, evening counts. */
  stock: { day: string; menu_item_id: string; start: number }[];
  sales: Sale[];
  counts: { day: string; menu_item_id: string; program: number; actual: number }[];
  events: ChangeEvent[];
  seq: number;
  nextId: number;
};

type Fail = { readonly fail: HttpResponse };
const isFail = (value: unknown): value is Fail => typeof value === 'object' && value !== null && 'fail' in value;
function fail(status: number, code: string, message: string, extra: Record<string, unknown> = {}): never {
  throw { fail: { status, body: { error: { code, message }, ...extra } } } satisfies Fail;
}

type Body = Record<string, unknown>;
const isBody = (value: unknown): value is Body => typeof value === 'object' && value !== null && !Array.isArray(value);
const asBody = (value: unknown): Body => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(400, 'bad_request', "Soʻrov tanasi notoʻgʻri");
  return value as Body;
};
const isPosInt = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1;

function withTotals(order: Order): Order {
  const subtotal = order.items.filter((i) => i.status !== 'void').reduce((sum, i) => sum + i.price * i.qty, 0);
  const service = Math.round((subtotal * SERVICE_PCT) / 100);
  return { ...order, subtotal, service_pct: SERVICE_PCT, service, total: subtotal - order.discount + service };
}

function findPortion(menu: Menu, portionId: string): { item: MenuItem; portion: Portion } | null {
  for (const cat of menu.categories) {
    for (const item of cat.items) {
      const portion = item.portions.find((p) => p.id === portionId);
      if (portion) return { item, portion };
    }
  }
  return null;
}

function parseQuery(path: string): { route: string; query: Record<string, string> } {
  const [rawRoute = '', rawQuery = ''] = path.split('?', 2);
  const pairs = rawQuery.split('&').filter(Boolean).map((part) => {
    const [k = '', v = ''] = part.split('=', 2);
    return [decodeURIComponent(k.replace(/\+/g, ' ')), decodeURIComponent(v.replace(/\+/g, ' '))] as const;
  });
  const route = rawRoute.length > 1 ? rawRoute.replace(/\/+$/, '') : rawRoute;
  return { route, query: Object.fromEntries(pairs) };
}

/** Kassa-local date `YYYY-MM-DD` (the phone's clock stands in for the kassa's in the demo). */
const dayOf = (ms: number): string => {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const isCount = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

const header = (headers: Record<string, string>, name: string): string | undefined =>
  Object.entries(headers).find(([k]) => k.toLowerCase() === name)?.[1];

// ---------- engine ----------

export function createEngine(options?: { now?: () => number; clipUrl?: string }): Engine {
  const now = options?.now ?? (() => Date.now());
  const iso = (ms: number = now()) => new Date(ms).toISOString();
  let state: State = seedState(now(), buildMenu());

  const newId = (prefix: string): string => {
    const id = `${prefix}-${state.nextId}`;
    state = { ...state, nextId: state.nextId + 1 };
    return id;
  };
  const newToken = (prefix: string): string =>
    `${prefix}_${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 12)}${newId('t')}`;

  const emit = (type: ChangeEvent['type'], data: unknown): void => {
    const seq = state.seq + 1;
    const event = { seq, type, at: iso(), data } as ChangeEvent;
    state = { ...state, seq, events: [...state.events, event].slice(-KEEP_EVENTS) };
  };
  const floor = createFloor({ now, iso, dayOf, emit, fail, ...(options?.clipUrl ? { clipUrl: options.clipUrl } : {}) });
  const people = createPeople(STAFF, { fail, newId, iso, now });
  // «Zagotovka»: a batch's pieces go to today's «bor son» exactly as «+N» does (same station rule for a cook).
  const prep = createPrep({
    now, iso, dayOf, newId, emit, fail,
    addPieces: (staff, id, qty) => ({ name: dish(id).name_uz, stock: setStock(staff, { menu_item_id: id, mode: 'add', qty }) }),
    stockOf: (id) => stockRow(dayOf(now()), dish(id)),
    stationOf: (id) => dish(id).station,
  });
  // «Spisat» (kassa 0.1.13): written-off pieces leave the day's «bor son» too (the waiter's count follows).
  const spisat = createSpisat({
    now, iso, dayOf, newId, emit, fail,
    dishes: () => allItems(),
    startOf: (day, id) => startOf(day, id),
    toTables: (day, id) => toTables(day, id),
    takeaway: (day, id) => takeawayOf(day, id).qty,
    otkaz: (day, id) => oversight.otkazOf(day, id),
    stockChanged: (day, id) => stockEvent(day, dish(id)),
  });
  // «Bron» (kassa 0.1.14): its dishes wait here until «Keldi» opens the bill and sends them.
  const bron = createBron({
    now, iso, dayOf, newId, emit, fail,
    table: (id) => {
      const t = TABLES.find((x) => x.id === id);
      return t ? { id: t.id, name: t.name, zone_name: ZONES.find((z) => z.id === t.zone_id)?.name ?? '' } : null;
    },
    portion: (id) => (typeof id === 'string' ? findPortion(state.menu, id) : null),
    openBill: (staff, tableId, guests) => openBill(staff, tableId, guests),
    addDishes: (orderId, clientRef, items) => addItems(orderId, { client_ref: clientRef, items }),
    order: (id) => getOrder(id),
  });
  // Kassa 0.1.15 manager's phone: sample closed bills, the audit of voids, the paired devices («Uzish»), cooked voids.
  const oversight = createOversight({
    now, iso, dayOf, fail,
    portions: () => allItems().filter((i) => i.active).flatMap((item) => item.portions.map((portion) => ({ item, portion }))),
    orders: () => state.orders,
    devices: () => state.devices,
    lastLogin: (deviceId) => {
      const last = state.sessions.filter((x) => x.device_id === deviceId).at(-1);
      return last ? { staff_name: last.staff.name, role: last.staff.role, at: iso(last.expires_at - TOKEN_TTL_MS), active: last.expires_at > now() } : null;
    },
    revoke: (deviceId) => {
      state = { ...state, devices: state.devices.filter((d) => d.id !== deviceId), sessions: state.sessions.filter((x) => x.device_id !== deviceId) };
    },
  });
  const itemEvent = (order: Order, item: OrderItem): ItemEventData => ({ ...item, order_id: order.id, table_name: order.table_name });
  const getOrder = (id: string): Order => state.orders.find((o) => o.id === id) ?? fail(404, 'not_found', 'Buyurtma topilmadi');
  const saveOrder = (order: Order): Order => {
    const next = withTotals(order);
    const exists = state.orders.some((o) => o.id === next.id);
    state = { ...state, orders: exists ? state.orders.map((o) => (o.id === next.id ? next : o)) : [...state.orders, next] };
    return next;
  };

  // --- auth ---
  const requireDevice = (req: HttpRequest): Device => {
    const token = header(req.headers, 'x-device');
    return state.devices.find((d) => d.token === token) ?? fail(401, 'device_unknown', "Qurilma roʻyxatdan oʻtmagan");
  };
  const requireStaff = (req: HttpRequest, device: Device): Session => {
    const auth = header(req.headers, 'authorization') ?? '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const session = state.sessions.find((s) => s.token === token && s.device_id === device.id);
    if (!session || session.expires_at <= now() || !people.isActive(session.staff.id)) fail(401, 'unauthorized', 'Qaytadan PIN kiriting');
    return session;
  };

  const pair = (body: Body) => {
    if (body.code !== DEMO_PAIRING_CODE) fail(403, 'bad_code', "Ulanish kodi notoʻgʻri");
    const kind = body.kind ?? 'phone';
    if (kind !== 'phone' && kind !== 'tablet' && kind !== 'menu' && kind !== 'camera') fail(400, 'bad_request', "Qurilma turi notoʻgʻri");
    const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : 'Qurilma';
    const device: Device = { id: newId('dev'), token: newToken('dev'), name, kind, created_at: iso() };
    state = { ...state, devices: [...state.devices, device] };
    return { device_id: device.id, device_token: device.token };
  };

  /** PIN or Telegram code (kassa 0.1.5): wrong ones of both count in the same 5-per-5-minutes device limit. */
  const signIn = (device: Device, who: () => Person) => {
    const since = now() - PIN_WINDOW_MS;
    const recent = state.pinFails.filter((f) => f.at > since);
    state = { ...state, pinFails: recent };
    if (recent.filter((f) => f.device_id === device.id).length >= PIN_MAX_FAILS) {
      fail(429, 'too_many_attempts', "Juda koʻp urinish. 5 daqiqadan soʻng qayta urinib koʻring");
    }
    const staff = (() => {
      try {
        return who();
      } catch (error) {
        if (isFail(error) && error.fail.status === 401) state = { ...state, pinFails: [...recent, { device_id: device.id, at: now() }] };
        throw error;
      }
    })();
    const session: Session = {
      token: newToken('stf'),
      staff: { id: staff.id, name: staff.name, role: staff.role, station: staff.station ?? null },
      device_id: device.id,
      expires_at: now() + TOKEN_TTL_MS,
    };
    state = { ...state, sessions: [...state.sessions.filter((s) => s.expires_at > now()), session] };
    return { token: session.token, expires_at: iso(session.expires_at), staff: session.staff };
  };
  const login = (device: Device, body: Body) => signIn(device, () => people.byPin(body.pin) ?? fail(401, 'bad_pin', "PIN notoʻgʻri"));

  // --- tables & orders ---
  const tables = () => ({
    zones: ZONES.map((zone): Zone => ({
      ...zone,
      tables: TABLES.filter((t) => t.zone_id === zone.id).map((t) => {
        const open = state.orders.find((o) => o.table_id === t.id && o.status === 'open');
        const openOrder = open
          ? { id: open.id, total: open.total, waiter_id: open.waiter_id, waiter_name: open.waiter_name, opened_at: open.opened_at }
          : null;
        return { id: t.id, name: t.name, seats: t.seats, open_order: openOrder, reservation: bron.onTable(t.id) };
      }),
    })),
  });

  /** A bill on a table (also «Keldi»): 409 `table_busy` with its `order_id` when the table already has one. */
  const openBill = (staff: Staff, tableId: unknown, guests: number): Order => {
    const table = TABLES.find((t) => t.id === tableId) ?? fail(404, 'not_found', 'Stol topilmadi');
    const busy = state.orders.find((o) => o.table_id === table.id && o.status === 'open');
    if (busy) fail(409, 'table_busy', 'Stol band', { order_id: busy.id });
    const order = saveOrder({
      id: newId('ord'), table_id: table.id, table_name: table.name, waiter_id: staff.id,
      waiter_name: staff.name, status: 'open', guests, opened_at: iso(), closed_at: null, items: [],
      subtotal: 0, discount: 0, service_pct: SERVICE_PCT, service: 0, total: 0,
    });
    emit('order.opened', order);
    emit('tables.updated', {});
    return order;
  };
  const openOrder = (session: Session, body: Body): Order => {
    const guests = body.guests ?? 1;
    if (!isPosInt(guests)) fail(400, 'bad_request', "Mehmonlar soni notoʻgʻri");
    const order = openBill(session.staff, body.table_id, guests);
    // Kassa 0.1.14: a bron never refuses the bill; while one warns on this table its booker is told.
    bron.onBillOpened(order.table_id, order, session.staff);
    return order;
  };

  const listOrders = (session: Session, query: Record<string, string>) => {
    const orders = state.orders.filter(
      (o) => (!query.status || o.status === query.status) && (query.mine !== '1' || o.waiter_id === session.staff.id),
    );
    return { orders };
  };

  const addItems = (orderId: string, body: Body): Order => {
    const order = getOrder(orderId);
    const ref = body.client_ref;
    if (typeof ref !== 'string' || !ref.trim()) fail(400, 'bad_request', 'client_ref kerak');
    const refKey = `${order.id}|${ref}`;
    if (state.refs.includes(refKey)) return order;
    if (order.status !== 'open') fail(409, 'order_not_open', 'Buyurtma yopilgan');
    if (!Array.isArray(body.items) || body.items.length === 0) fail(400, 'bad_request', "Taomlar roʻyxati boʻsh");
    const sentAt = iso();
    const newItems = body.items.map((line: unknown): OrderItem => {
      const l = asBody(line);
      const found = typeof l.portion_id === 'string' ? findPortion(state.menu, l.portion_id) : null;
      if (!found) fail(400, 'bad_request', 'Taom topilmadi');
      if (found.item.stopped === true) fail(409, 'item_stopped', `«${found.item.name_uz}» tugagan (stop-list)`);
      if (!found.item.active) fail(409, 'item_inactive', `«${found.item.name_uz}» oʻchirilgan`);
      if (!isPosInt(l.qty)) fail(400, 'bad_request', "Miqdor notoʻgʻri");
      if (l.comment !== undefined && l.comment !== null && typeof l.comment !== 'string') fail(400, 'bad_request', "Izoh notoʻgʻri");
      return {
        id: '', menu_item_id: found.item.id, portion_id: found.portion.id, name_uz: found.item.name_uz,
        name_ru: found.item.name_ru, label: found.portion.label, qty: l.qty, price: found.portion.price,
        comment: typeof l.comment === 'string' ? l.comment : '', station: found.item.station, status: 'new',
        sent_at: sentAt, started_at: null, ready_at: null, served_at: null, void_reason: null,
      };
    });
    const day = dayOf(Date.parse(sentAt));
    const withIds = newItems.map((item) => ({ ...item, id: newId('itm') }));
    const saved = saveOrder({ ...order, items: [...order.items, ...withIds] });
    new Set(withIds.map((i) => dish(i.menu_item_id))).forEach((item) => stockEvent(day, item));
    state = { ...state, refs: [...state.refs, refKey] };
    withIds.forEach((item) => emit('item.created', itemEvent(saved, item)));
    emit('order.updated', saved);
    emit('tables.updated', {});
    return saved;
  };

  const changeStatus = (session: Session, itemId: string, body: Body): Order => {
    const order = state.orders.find((o) => o.items.some((i) => i.id === itemId)) ?? fail(404, 'not_found', 'Taom topilmadi');
    const item = order.items.find((i) => i.id === itemId) ?? fail(404, 'not_found', 'Taom topilmadi');
    const target = body.status;
    if (target !== 'started' && target !== 'ready' && target !== 'served' && target !== 'void') {
      fail(400, 'bad_request', "Holat notoʻgʻri");
    }
    if (!roleAllows(session.staff, order, item, target)) fail(403, 'forbidden', "Bu amal sizga ruxsat etilmagan");
    if (order.status !== 'open') fail(409, 'order_closed', 'Hisob yopilgan');
    if (!TRANSITIONS[item.status].includes(target)) {
      fail(409, 'bad_transition', `"${item.status}" holatidan "${target}" holatiga o'tib bo'lmaydi`);
    }
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (target === 'void' && !reason) fail(400, 'reason_required', "Bekor qilish sababini yozing");
    const at = iso();
    const updated: OrderItem = {
      ...item,
      status: target,
      ...(target === 'started' ? { started_at: at } : {}),
      ...(target === 'ready' ? { ready_at: at } : {}),
      ...(target === 'served' ? { served_at: at } : {}),
      ...(target === 'void' ? { void_reason: reason } : {}),
    };
    const saved = saveOrder({ ...order, items: order.items.map((i) => (i.id === itemId ? updated : i)) });
    if (target === 'void') {
      oversight.voided(session.staff, saved, item, reason);
      stockEvent(dayOf(Date.parse(item.sent_at)), dish(item.menu_item_id));
    }
    emit('item.status', itemEvent(saved, updated));
    emit('order.updated', saved);
    emit('tables.updated', {});
    return saved;
  };

  // --- stop-list (kassa 0.1.3): kitchen staff, manager, director ---
  const setStopped = (session: Session, itemId: string, body: Body) => {
    if (!['cook', 'manager', 'admin'].includes(session.staff.role)) fail(403, 'forbidden', "Bu amal sizga ruxsat etilmagan");
    if (typeof body.stopped !== 'boolean') fail(400, 'bad_request', 'stopped kerak');
    const stopped = body.stopped;
    const exists = state.menu.categories.some((c) => c.items.some((i) => i.id === itemId));
    if (!exists) fail(404, 'not_found', 'Taom topilmadi');
    const version = state.menu.version + 1;
    const categories = state.menu.categories.map((c) => ({
      ...c,
      items: c.items.map((i) => (i.id === itemId ? { ...i, stopped, active: !stopped } : i)),
    }));
    state = { ...state, menu: { version, categories } };
    emit('menu.updated', { version });
    return { id: itemId, stopped, version };
  };

  // --- station sales «Sotuv» (kassa 0.1.5): «bor son», takeaway sales, evening count ---
  const allItems = (): MenuItem[] => state.menu.categories.flatMap((c) => c.items);
  const dish = (id: unknown): MenuItem => allItems().find((i) => i.id === id) ?? fail(404, 'not_found', 'Taom topilmadi');
  const startOf = (day: string, id: string): number | null =>
    state.stock.find((s) => s.day === day && s.menu_item_id === id)?.start ?? null;
  const toTables = (day: string, id: string): number =>
    state.orders
      .flatMap((o) => o.items)
      .filter((i) => i.menu_item_id === id && i.status !== 'void' && dayOf(Date.parse(i.sent_at)) === day)
      .reduce((n, i) => n + i.qty, 0);
  const takeawayOf = (day: string, id: string) =>
    state.sales
      .filter((sale) => sale.day === day && sale.voided_at === null)
      .flatMap((sale) => sale.lines)
      .filter((l) => l.menu_item_id === id)
      .reduce((acc, l) => ({ qty: acc.qty + l.qty, sum: acc.sum + l.qty * l.price }), { qty: 0, sum: 0 });
  const remainingOf = (day: string, id: string): number | null => {
    const start = startOf(day, id);
    return start === null ? null : start - toTables(day, id) - takeawayOf(day, id).qty - spisat.spisatOf(day, id) - oversight.otkazOf(day, id);
  };
  const stockRow = (day: string, item: MenuItem): StockItem => {
    const start = startOf(day, item.id);
    const away = takeawayOf(day, item.id);
    const count = state.counts.find((c) => c.day === day && c.menu_item_id === item.id);
    return {
      menu_item_id: item.id, name_uz: item.name_uz, station: item.station, tracked: start !== null, start: start ?? 0,
      to_tables: toTables(day, item.id), takeaway: away.qty, otkaz: oversight.otkazOf(day, item.id), remaining: remainingOf(day, item.id),
      takeaway_sum: away.sum, counted: count?.actual ?? null, diff: count ? count.actual - count.program : null, unit_cost: null,
    };
  };
  const stockEvent = (day: string, item: MenuItem): void => {
    const start = startOf(day, item.id);
    if (start !== null) emit('stock.updated', { day, menu_item_id: item.id, station: item.station, start, remaining: remainingOf(day, item.id) });
  };
  // Kassa 0.1.12+: «bor son» never refuses a waiter order or a sale; the count may go below zero (pieces sold that no
  // zagotovka covers, «zagotovka yozilmagan: -N»). The stop-list is the only hard block.
  /** Kitchen staff with a station: only that station's dishes. Cashier, manager, director, station-less cook: any. */
  const stockRights = (staff: Staff, dishStation: string): void => {
    const { role, station } = staff;
    if (role === 'waiter') fail(403, 'forbidden', "Bu amal sizga ruxsat etilmagan");
    if (role === 'cook' && station && station !== dishStation) {
      fail(403, 'forbidden', `Bu taom «${dishStation}» stansiyasiniki, sizniki «${station}»`);
    }
  };
  const stationFilter = (value: string | undefined): Station | null => {
    const s = (value ?? '').trim();
    if (s === '' || s === 'all') return null;
    return STATIONS.includes(s as Station) ? (s as Station) : fail(400, 'bad_request', "Nomaʼlum stansiya");
  };
  const dayParam = (value: string | undefined): string => {
    if (value === undefined || value === '') return dayOf(now());
    return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : fail(400, 'bad_request', 'Sana notoʻgʻri');
  };

  const stationDay = (query: Record<string, string>) => {
    const filter = stationFilter(query.station);
    const day = dayParam(query.day);
    const items = state.menu.categories
      .slice()
      .sort((a, b) => a.sort - b.sort)
      .flatMap((c) => c.items)
      .filter((i) => filter === null || i.station === filter)
      .map((i) => ({ item: i, row: stockRow(day, i) }))
      // The kassa's own «off» dishes are listed only when they had something today.
      .filter(({ item, row }) => item.active || item.stopped === true || row.tracked || row.takeaway > 0 || row.counted !== null)
      .map(({ row }) => row);
    const live = state.sales.filter((sale) => sale.day === day && sale.voided_at === null && (filter === null || sale.station === filter));
    const tracked = items.filter((i) => i.tracked);
    const sum = (rows: StockItem[], pick: (r: StockItem) => number) => rows.reduce((n, r) => n + pick(r), 0);
    return {
      day, station: filter ?? 'all', items,
      totals: {
        start: sum(tracked, (r) => r.start), to_tables: sum(tracked, (r) => r.to_tables), takeaway: sum(items, (r) => r.takeaway),
        otkaz: sum(tracked, (r) => r.otkaz ?? 0),
        remaining: sum(tracked, (r) => r.remaining ?? 0), takeaway_sum: sum(items, (r) => r.takeaway_sum),
        takeaway_cash: live.reduce((n, sale) => n + sale.paid, 0), sales: live.length,
      },
    };
  };

  const setStock = (staff: Staff, body: Body): StockItem => {
    const item = dish(body.menu_item_id);
    stockRights(staff, item.station);
    const day = dayOf(now());
    const before = startOf(day, item.id);
    const sold = toTables(day, item.id) + takeawayOf(day, item.id).qty + spisat.spisatOf(day, item.id) + oversight.otkazOf(day, item.id);
    const { mode, qty } = body;
    const after =
      mode === 'set' && isCount(qty, 0, MAX_PIECES) ? sold + qty
      : mode === 'add' && isCount(qty, 1, MAX_PIECES) ? (before ?? sold) + qty
      : mode === 'clear' ? null
      : fail(400, 'bad_request', `Soni 0–${MAX_PIECES} (qoʻshishda 1 dan)`);
    const others = state.stock.filter((s) => !(s.day === day && s.menu_item_id === item.id));
    state = { ...state, stock: after === null ? others : [...others, { day, menu_item_id: item.id, start: after }] };
    if (after === null) emit('stock.updated', { day, menu_item_id: item.id, station: item.station, start: 0, remaining: null });
    else stockEvent(day, item);
    return stockRow(day, item);
  };

  const sell = (session: Session, body: Body): Sale => {
    if (session.staff.role === 'waiter') fail(403, 'forbidden', "Bu amal sizga ruxsat etilmagan");
    const ref = typeof body.client_ref === 'string' ? body.client_ref.trim() : '';
    if (!ref) fail(400, 'bad_request', 'client_ref majburiy');
    const seen = state.sales.find((sale) => sale.client_ref === ref);
    if (seen) return seen;
    if (!Array.isArray(body.items) || body.items.length === 0) fail(400, 'bad_request', "Taomlar roʻyxati boʻsh");
    const wanted = body.items.map((line: unknown) => {
      const l = asBody(line);
      if (!isCount(l.qty, 1, 999)) fail(400, 'bad_request', 'Miqdor 1–999');
      const found = typeof l.portion_id === 'string' ? findPortion(state.menu, l.portion_id) : null;
      if (!found) fail(404, 'not_found', 'Porsiya topilmadi');
      if (found.item.stopped === true) fail(409, 'item_stopped', `«${found.item.name_uz}» tugagan (stop-list)`);
      if (!found.item.active) fail(409, 'item_inactive', `«${found.item.name_uz}» hozir mavjud emas`);
      stockRights(session.staff, found.item.station);
      return { ...found, qty: l.qty };
    });
    const total = wanted.reduce((n, w) => n + w.qty * w.portion.price, 0);
    const paid = body.paid === undefined || body.paid === null ? total : body.paid;
    if (!isCount(paid, 0, Number.MAX_SAFE_INTEGER)) fail(400, 'bad_request', "Toʻlangan summa notoʻgʻri");
    if (paid > total) fail(400, 'bad_request', `Toʻlangan ${paid} soʻm, sotuv ${total} soʻm: qaytimni chiqarib, olingan pulni kiriting`);
    const day = dayOf(now());
    const first = wanted[0]?.item.station ?? null;
    const station = wanted.every((w) => w.item.station === first) ? first : (session.staff.station ?? null);
    const draft: Sale = {
      id: newId('sale'), client_ref: ref, day, station, staff_name: session.staff.name, total, paid, created_at: iso(),
      voided_at: null, void_reason: null,
      lines: wanted.map((w): SaleLine => ({
        menu_item_id: w.item.id, portion_id: w.portion.id, name_uz: w.item.name_uz, label: w.portion.label,
        station: w.item.station, qty: w.qty, price: w.portion.price, remaining: null,
      })),
    };
    state = { ...state, sales: [...state.sales, draft] };
    const sale = { ...draft, lines: draft.lines.map((l) => ({ ...l, remaining: remainingOf(day, l.menu_item_id) })) };
    state = { ...state, sales: state.sales.map((x) => (x.id === sale.id ? sale : x)) };
    new Set(wanted.map((w) => w.item)).forEach((item) => stockEvent(day, item));
    emit('station.sale', sale);
    return sale;
  };

  const voidSale = (session: Session, saleId: string, body: Body): Sale => {
    if (!['cashier', 'manager', 'admin'].includes(session.staff.role)) fail(403, 'forbidden', "Bu amal sizga ruxsat etilmagan");
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (!reason) fail(400, 'reason_required', 'Sabab majburiy');
    const sale = state.sales.find((x) => x.id === saleId) ?? fail(404, 'not_found', 'Sotuv topilmadi');
    if (sale.voided_at !== null) return sale;
    const voided: Sale = { ...sale, voided_at: iso(), void_reason: reason };
    state = { ...state, sales: state.sales.map((x) => (x.id === saleId ? voided : x)) };
    voided.lines.forEach((l) => stockEvent(sale.day, dish(l.menu_item_id)));
    emit('station.sale', voided);
    return voided;
  };

  const listSales = (query: Record<string, string>) => {
    const filter = stationFilter(query.station);
    const day = dayParam(query.day);
    const sales = state.sales.filter((sale) => sale.day === day && (filter === null || sale.station === filter));
    return { sales: [...sales].reverse() };
  };

  const countStock = (session: Session, body: Body): StockItem => {
    const item = dish(body.menu_item_id);
    stockRights(session.staff, item.station);
    if (!isCount(body.actual, 0, MAX_PIECES)) fail(400, 'bad_request', `Soni 0–${MAX_PIECES}`);
    const day = dayOf(now());
    const program = remainingOf(day, item.id) ?? fail(409, 'not_tracked', `«${item.name_uz}» uchun bugun «bor son» kiritilmagan`);
    const others = state.counts.filter((c) => !(c.day === day && c.menu_item_id === item.id));
    state = { ...state, counts: [...others, { day, menu_item_id: item.id, program, actual: body.actual }] };
    stockEvent(day, item);
    return stockRow(day, item);
  };

  // --- kitchen & changes ---
  const queue = (query: Record<string, string>) => {
    const station = query.station ?? 'all';
    if (station !== 'all' && !STATIONS.includes(station as Station)) fail(400, 'bad_request', "Boʻlim notoʻgʻri");
    const t = now();
    const targets = new Map(state.menu.categories.flatMap((c) => c.items.map((i) => [i.id, i.target_min] as const)));
    const items = state.orders
      .filter((o) => o.status === 'open')
      .flatMap((o) => o.items.map((i) => ({ order: o, item: i })))
      .filter(({ item }) => station === 'all' || item.station === station)
      .filter(({ item }) =>
        item.status === 'new' || item.status === 'started' ||
        (item.status === 'ready' && item.ready_at !== null && t - Date.parse(item.ready_at) <= READY_VISIBLE_MS))
      .map(({ order, item }): QueueItem => {
        const minutes = Math.max(0, Math.floor((t - Date.parse(item.sent_at)) / MINUTE));
        const target = targets.get(item.menu_item_id) ?? TARGET_MIN[item.station];
        return {
          ...item, order_id: order.id, table_name: order.table_name, waiter_name: order.waiter_name,
          minutes_waiting: minutes, late: item.status !== 'ready' && minutes > target,
        };
      });
    // Array.prototype.sort is stable: items sent in one request keep their order.
    return { items: [...items].sort((a, b) => Date.parse(a.sent_at) - Date.parse(b.sent_at)) };
  };

  const changes = (query: Record<string, string>) => {
    const since = query.since === undefined || query.since === '' ? 0 : Number(query.since);
    if (!Number.isInteger(since) || since < 0) fail(400, 'bad_request', "since notoʻgʻri");
    if (since === 0 || since >= state.seq) return { seq: state.seq, events: [] };
    const events = state.events.filter((e) => e.seq > since).slice(0, MAX_EVENTS_PER_POLL);
    const last = events[events.length - 1];
    return { seq: events.length === MAX_EVENTS_PER_POLL && last ? last.seq : state.seq, events };
  };

  // --- router ---
  const route = (req: HttpRequest): unknown => {
    const { route: path, query } = parseQuery(req.path);
    const key = `${req.method} ${path}`;
    const token = header(req.headers, 'x-device');
    if (state.devices.some((d) => d.kind === 'menu' && d.token === token)) {
      menuDeviceOnly(key, fail);
      return state.menu;
    }
    // The camera device (kassa 0.1.5): pushes alerts, nothing else.
    if (state.devices.some((d) => d.kind === 'camera' && d.token === token)) {
      if (key !== 'POST /v1/alerts') fail(403, 'device_kind', 'Bu qurilma faqat kamera ogohlantirishlarini yuboradi');
      return floor.ingest(asBody(req.body));
    }
    if (key === 'GET /v1/health') return { ok: true, version: VERSION, restaurant: RESTAURANT, server_time: iso(), staff_delete: true };
    if (key === 'POST /v1/devices/pair') return pair(asBody(req.body));

    const itemsMatch = /^\/v1\/orders\/([^/]+)\/items$/.exec(path);
    const orderMatch = /^\/v1\/orders\/([^/]+)$/.exec(path);
    const statusMatch = /^\/v1\/order-items\/([^/]+)\/status$/.exec(path);
    const stopMatch = /^\/v1\/menu-items\/([^/]+)\/stop$/.exec(path);
    const voidSaleMatch = /^\/v1\/station-sales\/([^/]+)\/void$/.exec(path);
    const known = new Set(['POST /v1/auth/pin', 'POST /v1/auth/logout', 'GET /v1/menu', 'GET /v1/tables', 'POST /v1/orders',
      'GET /v1/orders', 'GET /v1/kitchen/queue', 'GET /v1/changes', 'GET /v1/stations', 'GET /v1/station-stock',
      'POST /v1/station-stock', 'POST /v1/station-stock/count', 'GET /v1/station-sales', 'POST /v1/station-sales',
      'GET /v1/auth/staff', 'POST /v1/auth/otp/request', 'POST /v1/auth/otp/verify']);
    const floorHandler = floor.match(req.method, path);
    const peopleHandler = people.match(req.method, path);
    const prepHandler = prep.match(req.method, path);
    const spisatHandler = spisat.match(req.method, path);
    const bronHandler = bron.match(req.method, path);
    const oversightHandler = oversight.match(req.method, path);
    const isKnown =
      floorHandler !== null ||
      oversightHandler !== null ||
      bronHandler !== null ||
      prepHandler !== null ||
      spisatHandler !== null ||
      peopleHandler !== null ||
      known.has(key) || (req.method === 'POST' && (itemsMatch || statusMatch || stopMatch || voidSaleMatch)) || (req.method === 'GET' && orderMatch);
    if (!isKnown) fail(404, 'not_found', 'Manzil topilmadi');

    const device = requireDevice(req);
    if (key === 'POST /v1/auth/pin') return login(device, asBody(req.body));
    if (key === 'GET /v1/auth/staff') return people.loginList();
    if (key === 'POST /v1/auth/otp/request') return people.otpRequest(asBody(req.body));
    if (key === 'POST /v1/auth/otp/verify') return signIn(device, () => people.otpCheck(asBody(req.body)));
    const session = requireStaff(req, device);
    if (key === 'POST /v1/auth/logout') {
      state = { ...state, sessions: state.sessions.filter((s) => s.token !== session.token) };
      return { ok: true };
    }
    if (floorHandler) {
      const answer = floorHandler(session.staff, query, isBody(req.body) ? req.body : {});
      // Kassa 0.1.13 report lines from the live write-offs (the rest of the demo report is a fixed day).
      if (key !== 'GET /v1/reports/daily') return answer;
      const { report } = answer as DailyReportResponse;
      return { report: { ...report, ...spisat.report(report.day), otkaz: oversight.otkazReport(report.day) } };
    }
    if (oversightHandler) return oversightHandler(session.staff, device.id, query);
    if (prepHandler) return prepHandler(session.staff, query, isBody(req.body) ? req.body : {});
    if (spisatHandler) return spisatHandler(session.staff, query, isBody(req.body) ? req.body : {});
    if (bronHandler) return bronHandler(session.staff, query, isBody(req.body) ? req.body : {});
    if (peopleHandler) return peopleHandler(session.staff, req.method === 'GET' ? query : asBody(req.body));
    if (key === 'GET /v1/menu') return state.menu;
    if (key === 'GET /v1/tables') return tables();
    if (key === 'POST /v1/orders') return openOrder(session, asBody(req.body));
    if (key === 'GET /v1/orders') return listOrders(session, query);
    if (key === 'GET /v1/kitchen/queue') return queue(query);
    if (key === 'GET /v1/changes') return changes(query);
    if (key === 'GET /v1/stations') {
      return { stations: STATIONS.map((id) => ({ id, name_uz: STATION_NAMES[id][0], name_ru: STATION_NAMES[id][1] })) };
    }
    if (key === 'GET /v1/station-stock') return stationDay(query);
    if (key === 'POST /v1/station-stock') return setStock(session.staff, asBody(req.body));
    if (key === 'POST /v1/station-stock/count') return countStock(session, asBody(req.body));
    if (key === 'GET /v1/station-sales') return listSales(query);
    if (key === 'POST /v1/station-sales') return sell(session, asBody(req.body));
    if (voidSaleMatch) return voidSale(session, decodeURIComponent(voidSaleMatch[1] ?? ''), asBody(req.body));
    if (stopMatch) return setStopped(session, decodeURIComponent(stopMatch[1] ?? ''), asBody(req.body));
    if (itemsMatch) return addItems(decodeURIComponent(itemsMatch[1] ?? ''), asBody(req.body));
    if (statusMatch) return changeStatus(session, decodeURIComponent(statusMatch[1] ?? ''), asBody(req.body));
    const orderId = decodeURIComponent(orderMatch?.[1] ?? '');
    return oversight.order(orderId) ?? getOrder(orderId);
  };

  return {
    handle(req: HttpRequest): HttpResponse {
      try {
        const body = route(req);
        // A deep copy: callers (screens, tests) can never reach into the engine's state.
        return { status: 200, body: JSON.parse(JSON.stringify(body)) as unknown };
      } catch (error) {
        if (isFail(error)) return error.fail;
        const message = error instanceof Error ? error.message : String(error);
        return { status: 500, body: { error: { code: 'internal', message } } };
      }
    },
  };
}

// ---------- rules ----------

// Kassa 0.1.13: served also straight from new / started (the waiter's «Olib bordim»; the kitchen TVs only show).
const TRANSITIONS: Record<ItemStatus, readonly ItemStatus[]> = {
  // Kassa 0.1.14: `ready` straight from `new` too (the station cook's phone has only «Tayyor»).
  new: ['started', 'ready', 'served', 'void'],
  started: ['ready', 'served', 'void'],
  // Kassa 0.1.15: a cooked dish may still be voided («otkaz», the guest refused it) — manager / director only.
  ready: ['served', 'void'],
  served: ['void'],
  void: [],
};

/** Contract roles: cook → started/ready; waiter → served (any order), void (own order, only `new`); cashier → any but
 * voiding a cooked dish; manager / admin → any. */
function roleAllows(staff: Staff, order: Order, item: OrderItem, target: ItemStatus): boolean {
  const role: Role = staff.role;
  if (role === 'manager' || role === 'admin') return true;
  if (role === 'cashier') return !(target === 'void' && (item.status === 'ready' || item.status === 'served'));
  if (role === 'cook') return target === 'started' || target === 'ready';
  if (target === 'served') return true;
  return target === 'void' && order.waiter_id === staff.id && item.status === 'new';
}

// ---------- seed orders ----------

type SeedLine = { portion: string; qty: number; status: ItemStatus; sent: number; started?: number; ready?: number; served?: number; comment?: string };

function seedOrder(
  menu: Menu, t: number, id: string, firstItemId: number, table: string, waiter: StaffRecord, guests: number, openedMin: number,
  lines: SeedLine[],
): Order {
  const iso = (minAgo: number | undefined) => (minAgo === undefined ? null : new Date(t - minAgo * MINUTE).toISOString());
  const tbl = TABLES.find((x) => x.name === table) ?? TABLES[0];
  const items = lines.map((line, index): OrderItem => {
    const found = findPortion(menu, line.portion);
    if (!found) throw new Error(`seed portion missing: ${line.portion}`);
    return {
      id: `itm-${firstItemId + index}`, menu_item_id: found.item.id, portion_id: found.portion.id,
      name_uz: found.item.name_uz, name_ru: found.item.name_ru, label: found.portion.label, qty: line.qty,
      price: found.portion.price, comment: line.comment ?? '', station: found.item.station, status: line.status,
      sent_at: iso(line.sent) ?? '', started_at: iso(line.started), ready_at: iso(line.ready), served_at: iso(line.served),
      void_reason: null,
    };
  });
  return withTotals({
    id, table_id: tbl.id, table_name: tbl.name, waiter_id: waiter.id, waiter_name: waiter.name, status: 'open', guests,
    opened_at: iso(openedMin) ?? '', closed_at: null, items, subtotal: 0, discount: 0, service_pct: SERVICE_PCT, service: 0, total: 0,
  });
}

function seedState(t: number, menu: Menu): State {
  const [aziz, dilshod] = STAFF;
  const table3 = seedOrder(menu, t, 'ord-1', 1, '3', aziz, 3, 27, [
    { portion: 'mi-kok-choy-p1', qty: 1, status: 'served', sent: 26, started: 25, ready: 23, served: 22 },
    { portion: 'mi-osh-p1', qty: 2, status: 'started', sent: 26, started: 18 },
    { portion: 'mi-achchiq-p1', qty: 1, status: 'ready', sent: 26, started: 10, ready: 3 },
    { portion: 'mi-jigar-p1', qty: 3, status: 'new', sent: 4, comment: 'yaxshi pishsin' },
    { portion: 'mi-non-p1', qty: 2, status: 'new', sent: 4 },
  ]);
  const tableA2 = seedOrder(menu, t, 'ord-2', 6, 'A2', dilshod, 2, 9, [
    { portion: 'mi-lagmon-p1', qty: 1, status: 'new', sent: 7, comment: 'achchiq emas' },
    { portion: 'mi-shorva-p2', qty: 1, status: 'started', sent: 7, started: 4 },
    { portion: 'mi-qora-choy-p1', qty: 1, status: 'ready', sent: 7, started: 6, ready: 2 },
  ]);
  // seq starts at 1: `since=0` means "tell me the current seq", so a client must never be handed 0.
  return {
    menu, devices: [], sessions: [], pinFails: [], orders: [table3, tableA2], refs: [], events: [], seq: 1, nextId: 100,
    stock: [{ day: dayOf(t), menu_item_id: 'mi-samsa', start: 120 }, { day: dayOf(t), menu_item_id: 'mi-jigar', start: 40 }],
    sales: [], counts: [],
  };
}

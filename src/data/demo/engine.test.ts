import type { ChangesResponse, HttpResponse, Order, PairResponse, PinResponse, QueueResponse, TablesResponse } from '../contract';
import { createEngine, DEMO_PAIRING_CODE, DEMO_PINS, type Engine } from './engine';

const MINUTE = 60000;
const START = Date.parse('2026-12-09T12:00:00.000Z');

type Harness = {
  engine: Engine;
  advance: (ms: number) => void;
  pair: () => string;
  login: (device: string, pin: string) => Record<string, string>;
  get: (path: string, headers: Record<string, string>) => HttpResponse;
  post: (path: string, headers: Record<string, string>, body: unknown) => HttpResponse;
};

/** One engine on a hand-driven clock, so time-based rules (lockout, late, ready window) are tested exactly. */
function setup(): Harness {
  let t = START;
  const engine = createEngine({ now: () => t });
  const get = (path: string, headers: Record<string, string>) => engine.handle({ method: 'GET', path, headers });
  const post = (path: string, headers: Record<string, string>, body: unknown) => engine.handle({ method: 'POST', path, headers, body });
  const pair = () => (post('/v1/devices/pair', {}, { code: DEMO_PAIRING_CODE, name: 'Test', kind: 'phone' }).body as PairResponse).device_token;
  const login = (device: string, pin: string) => {
    const res = post('/v1/auth/pin', { 'X-Device': device }, { pin });
    expect(res.status).toBe(200);
    return { 'X-Device': device, Authorization: `Bearer ${(res.body as PinResponse).token}` };
  };
  return { engine, advance: (ms) => { t += ms; }, pair, login, get, post };
}

const errorCode = (res: HttpResponse) => (res.body as { error: { code: string } }).error.code;
const tableId = (h: Harness, auth: Record<string, string>, name: string) =>
  (h.get('/v1/tables', auth).body as TablesResponse).zones.flatMap((z) => z.tables).find((x) => x.name === name)?.id ?? '';
const portion = (menuItemId: string, n = 1) => `${menuItemId}-p${n}`;

const status = (h: Harness, auth: Record<string, string>, itemId: string, next: string, reason?: string) =>
  h.post(`/v1/order-items/${itemId}/status`, auth, { status: next, reason });

/** A waiter opens table 5 (empty in the seed) and sends Osh ×2 + Ko'k choy ×1. */
function openWithItems(h: Harness, auth: Record<string, string>) {
  const opened = h.post('/v1/orders', auth, { table_id: tableId(h, auth, '5'), guests: 2 });
  expect(opened.status).toBe(200);
  const order = opened.body as Order;
  const added = h.post(`/v1/orders/${order.id}/items`, auth, {
    client_ref: 'ref-1',
    items: [{ portion_id: portion('mi-osh'), qty: 2, comment: '' }, { portion_id: portion('mi-kok-choy'), qty: 1, comment: '' }],
  });
  expect(added.status).toBe(200);
  return added.body as Order;
}

describe('demo engine: gates', () => {
  it('health is open, but everything else needs a paired device (wrong code never yields a device)', () => {
    const h = setup();
    expect(h.get('/v1/health', {}).status).toBe(200);
    const bad = h.post('/v1/devices/pair', {}, { code: '000000', name: 'x', kind: 'phone' });
    expect(bad.status).toBe(403);
    expect(errorCode(bad)).toBe('bad_code');
    expect(errorCode(h.get('/v1/menu', {}))).toBe('device_unknown');
    expect(errorCode(h.post('/v1/auth/pin', { 'X-Device': 'forged' }, { pin: DEMO_PINS.waiter }))).toBe('device_unknown');
    const device = h.pair();
    // A paired device without a staff login still cannot read the menu.
    expect(errorCode(h.get('/v1/menu', { 'X-Device': device }))).toBe('unauthorized');
    expect(h.get('/v1/menu', h.login(device, DEMO_PINS.waiter)).status).toBe(200);
  });

  it('locks PIN entry for 5 min after 5 wrong PINs on that device only — even the right PIN is refused meanwhile', () => {
    const h = setup();
    const device = h.pair();
    const other = h.pair();
    for (let i = 0; i < 5; i += 1) expect(errorCode(h.post('/v1/auth/pin', { 'X-Device': device }, { pin: '0000' }))).toBe('bad_pin');
    const locked = h.post('/v1/auth/pin', { 'X-Device': device }, { pin: DEMO_PINS.waiter });
    expect(locked.status).toBe(429);
    expect(errorCode(locked)).toBe('too_many_attempts');
    expect(h.post('/v1/auth/pin', { 'X-Device': other }, { pin: DEMO_PINS.waiter }).status).toBe(200);
    h.advance(5 * MINUTE + 1);
    expect(h.post('/v1/auth/pin', { 'X-Device': device }, { pin: DEMO_PINS.waiter }).status).toBe(200);
  });

  it('expires the staff token after 16 h and logout ends it at once', () => {
    const h = setup();
    const device = h.pair();
    const auth = h.login(device, DEMO_PINS.waiter);
    h.advance(16 * 60 * MINUTE);
    expect(errorCode(h.get('/v1/tables', auth))).toBe('unauthorized');
    const fresh = h.login(device, DEMO_PINS.waiter);
    expect(h.post('/v1/auth/logout', fresh, {}).status).toBe(200);
    expect(errorCode(h.get('/v1/tables', fresh))).toBe('unauthorized');
  });

  it('answers unknown routes with 404 not_found', () => {
    const h = setup();
    expect(errorCode(h.get('/v1/nothing', {}))).toBe('not_found');
  });
});

describe('demo engine: orders', () => {
  it('refuses a second order on a busy table and points to the open one, so the app can jump to it', () => {
    const h = setup();
    const auth = h.login(h.pair(), DEMO_PINS.waiter);
    const first = h.post('/v1/orders', auth, { table_id: tableId(h, auth, '5'), guests: 2 }).body as Order;
    const second = h.post('/v1/orders', h.login(h.pair(), DEMO_PINS.waiter2), { table_id: tableId(h, auth, '5'), guests: 4 });
    expect(second.status).toBe(409);
    expect(errorCode(second)).toBe('table_busy');
    expect((second.body as { order_id: string }).order_id).toBe(first.id);
    const table = (h.get('/v1/tables', auth).body as TablesResponse).zones.flatMap((z) => z.tables).find((x) => x.name === '5');
    expect(table?.open_order?.id).toBe(first.id);
  });

  it('treats a retried send (same client_ref) as already done: no duplicate items, no kitchen duplicates, no new events', () => {
    const h = setup();
    const auth = h.login(h.pair(), DEMO_PINS.waiter);
    const order = openWithItems(h, auth);
    const seqBefore = (h.get('/v1/changes?since=0', auth).body as ChangesResponse).seq;
    const retry = h.post(`/v1/orders/${order.id}/items`, auth, {
      client_ref: 'ref-1',
      items: [{ portion_id: portion('mi-osh'), qty: 2, comment: '' }, { portion_id: portion('mi-kok-choy'), qty: 1, comment: '' }],
    });
    expect(retry.status).toBe(200);
    expect((retry.body as Order).items).toHaveLength(2);
    expect((retry.body as Order).total).toBe(order.total);
    expect((h.get('/v1/changes?since=0', auth).body as ChangesResponse).seq).toBe(seqBefore);
    const queued = (h.get('/v1/kitchen/queue?station=all', auth).body as QueueResponse).items.filter((i) => i.order_id === order.id);
    expect(queued).toHaveLength(2);
  });

  it('rejects a whole batch with an unknown portion or a bad qty and adds nothing from it', () => {
    const h = setup();
    const auth = h.login(h.pair(), DEMO_PINS.waiter);
    const order = openWithItems(h, auth);
    const bad = h.post(`/v1/orders/${order.id}/items`, auth, {
      client_ref: 'ref-2',
      items: [{ portion_id: portion('mi-osh'), qty: 1, comment: '' }, { portion_id: 'nope', qty: 1, comment: '' }],
    });
    expect(errorCode(bad)).toBe('bad_request');
    const zeroQty = h.post(`/v1/orders/${order.id}/items`, auth, { client_ref: 'ref-3', items: [{ portion_id: portion('mi-osh'), qty: 0, comment: '' }] });
    expect(errorCode(zeroQty)).toBe('bad_request');
    expect((h.get(`/v1/orders/${order.id}`, auth).body as Order).items).toHaveLength(2);
  });

  it('computes totals as subtotal + 10% service, and a voided item stops counting', () => {
    const h = setup();
    const auth = h.login(h.pair(), DEMO_PINS.waiter);
    const order = openWithItems(h, auth);
    // Osh 45 000 × 2 + Ko'k choy 8 000 = 98 000; service 9 800; total 107 800.
    expect(order).toMatchObject({ subtotal: 98000, service_pct: 10, service: 9800, discount: 0, total: 107800 });
    const tea = order.items.find((i) => i.menu_item_id === 'mi-kok-choy');
    const voided = h.post(`/v1/order-items/${tea?.id}/status`, auth, { status: 'void', reason: 'mehmon voz kechdi' }).body as Order;
    expect(voided).toMatchObject({ subtotal: 90000, service: 9000, total: 99000 });
  });

  it('lists only my open orders with mine=1', () => {
    const h = setup();
    const aziz = h.login(h.pair(), DEMO_PINS.waiter);
    const dilshod = h.login(h.pair(), DEMO_PINS.waiter2);
    const mine = (h.get('/v1/orders?status=open&mine=1', dilshod).body as { orders: Order[] }).orders;
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((o) => o.waiter_name === 'Dilshod' && o.status === 'open')).toBe(true);
    expect((h.get('/v1/orders?status=open', aziz).body as { orders: Order[] }).orders.length).toBeGreaterThan(mine.length);
  });
});

describe('demo engine: item status rules', () => {
  it('walks an item new → started → ready (cook) → served (waiter) and stamps each time', () => {
    const h = setup();
    const waiter = h.login(h.pair(), DEMO_PINS.waiter);
    const cook = h.login(h.pair(), DEMO_PINS.cook);
    const itemId = openWithItems(h, waiter).items[0]?.id ?? '';
    expect(status(h, cook, itemId, 'started').status).toBe(200);
    h.advance(MINUTE);
    const ready = status(h, cook, itemId, 'ready').body as Order;
    expect(ready.items[0]).toMatchObject({ status: 'ready', ready_at: new Date(START + MINUTE).toISOString() });
    expect(ready.items[0]?.started_at).toBe(new Date(START).toISOString());
    const served = status(h, waiter, itemId, 'served').body as Order;
    expect(served.items[0]?.status).toBe('served');
  });

  it('keeps roles apart: a waiter cannot start cooking, a cook cannot serve', () => {
    const h = setup();
    const waiter = h.login(h.pair(), DEMO_PINS.waiter);
    const cook = h.login(h.pair(), DEMO_PINS.cook);
    const itemId = openWithItems(h, waiter).items[0]?.id ?? '';
    expect(status(h, waiter, itemId, 'started').status).toBe(403);
    expect(errorCode(status(h, waiter, itemId, 'started'))).toBe('forbidden');
    status(h, cook, itemId, 'started');
    status(h, cook, itemId, 'ready');
    expect(status(h, cook, itemId, 'served').status).toBe(403);
  });

  it('serves straight from new, like kassa 0.1.13 (the TVs only show: «Olib bordim» takes the dish off), never twice', () => {
    const h = setup();
    const waiter = h.login(h.pair(), DEMO_PINS.waiter);
    const itemId = openWithItems(h, waiter).items[0]?.id ?? '';
    expect((status(h, waiter, itemId, 'served').body as Order).items[0]?.status).toBe('served');
    const again = status(h, waiter, itemId, 'served');
    expect(again.status).toBe(409);
    expect(errorCode(again)).toBe('bad_transition');
    // A served dish is on the bill: the waiter cannot void it any more (only a new dish of their own).
    expect(status(h, waiter, itemId, 'void').status).toBe(403);
  });

  it('lets a waiter void only a new item of their own order, and only with a reason', () => {
    const h = setup();
    const aziz = h.login(h.pair(), DEMO_PINS.waiter);
    const dilshod = h.login(h.pair(), DEMO_PINS.waiter2);
    const cook = h.login(h.pair(), DEMO_PINS.cook);
    const order = openWithItems(h, aziz);
    const [osh, tea] = order.items;
    expect(errorCode(status(h, aziz, osh?.id ?? '', 'void', '  '))).toBe('reason_required');
    expect(errorCode(status(h, dilshod, osh?.id ?? '', 'void', 'xato'))).toBe('forbidden');
    status(h, cook, tea?.id ?? '', 'started');
    expect(errorCode(status(h, aziz, tea?.id ?? '', 'void', 'xato'))).toBe('forbidden');
    const ok = status(h, aziz, osh?.id ?? '', 'void', 'xato kiritildi');
    expect(ok.status).toBe(200);
    expect((ok.body as Order).items[0]).toMatchObject({ status: 'void', void_reason: 'xato kiritildi' });
  });
});

describe('demo engine: kitchen queue and live changes', () => {
  it('flags an item late once more minutes passed than its target, and drops ready items after 10 min', () => {
    const h = setup();
    const waiter = h.login(h.pair(), DEMO_PINS.waiter);
    const cook = h.login(h.pair(), DEMO_PINS.cook);
    const order = openWithItems(h, waiter);
    const mine = () => (h.get('/v1/kitchen/queue?station=bar', cook).body as QueueResponse).items.filter((i) => i.order_id === order.id);
    expect(mine()).toHaveLength(1); // only the tea is a bar item
    h.advance(5 * MINUTE);
    expect(mine()[0]).toMatchObject({ minutes_waiting: 5, late: false }); // bar target 5: not over yet
    h.advance(MINUTE);
    expect(mine()[0]).toMatchObject({ minutes_waiting: 6, late: true });
    const teaId = mine()[0]?.id ?? '';
    status(h, cook, teaId, 'started');
    status(h, cook, teaId, 'ready');
    expect(mine()[0]).toMatchObject({ status: 'ready', late: false });
    h.advance(10 * MINUTE + 1);
    expect(mine()).toHaveLength(0);
  });

  it('lists the queue oldest-sent first and the seed already has a late item', () => {
    const h = setup();
    const items = (h.get('/v1/kitchen/queue', h.login(h.pair(), DEMO_PINS.cook)).body as QueueResponse).items;
    const sent = items.map((i) => Date.parse(i.sent_at));
    expect(sent).toEqual([...sent].sort((a, b) => a - b));
    expect(items.some((i) => i.late)).toBe(true);
  });

  it('since=0 gives only the cursor; later polls get every event after it, in order', () => {
    const h = setup();
    const waiter = h.login(h.pair(), DEMO_PINS.waiter);
    const first = h.get('/v1/changes?since=0', waiter).body as ChangesResponse;
    expect(first.events).toEqual([]);
    expect(first.seq).toBeGreaterThan(0); // a 0 cursor would make the client re-ask since=0 forever
    const order = openWithItems(h, waiter);
    const next = h.get(`/v1/changes?since=${first.seq}`, waiter).body as ChangesResponse;
    expect(next.events.map((e) => e.type)).toEqual([
      'order.opened', 'tables.updated', 'item.created', 'item.created', 'order.updated', 'tables.updated',
    ]);
    expect(next.events.map((e) => e.seq)).toEqual(next.events.map((_, i) => first.seq + i + 1));
    expect(next.seq).toBe(first.seq + 6);
    expect(next.events[2]?.data).toMatchObject({ order_id: order.id, table_name: '5', status: 'new' });
    expect((h.get(`/v1/changes?since=${next.seq}`, waiter).body as ChangesResponse).events).toEqual([]);
  });
});

describe('demo engine: stop-list, stations, roles (kassa 0.1.3 shape)', () => {
  it('a cook stops a dish: waiters cannot order it, the menu says so, and switching it back restores it', () => {
    const h = setup();
    const device = h.pair();
    const waiter = h.login(device, DEMO_PINS.waiter);
    const cook = h.login(device, DEMO_PINS.cook);
    // A waiter may not touch the stop-list: only the kitchen, the manager and the director.
    expect(errorCode(h.post('/v1/menu-items/mi-osh/stop', waiter, { stopped: true }))).toBe('forbidden');
    const stopped = h.post('/v1/menu-items/mi-osh/stop', cook, { stopped: true });
    expect(stopped.status).toBe(200);
    const menu = h.get('/v1/menu', waiter).body as import('../contract').Menu;
    const osh = menu.categories.flatMap((c) => c.items).find((i) => i.id === 'mi-osh');
    // Still in the menu (shown greyed), not orderable.
    expect(osh).toMatchObject({ stopped: true, active: false });
    const order = h.post('/v1/orders', waiter, { table_id: tableId(h, waiter, '5'), guests: 2 }).body as Order;
    const refused = h.post(`/v1/orders/${order.id}/items`, waiter, { client_ref: 'r1', items: [{ portion_id: portion('mi-osh'), qty: 1 }] });
    expect(refused.status).toBe(409);
    expect(errorCode(refused)).toBe('item_stopped');
    // Phones refetch the menu on this event.
    const events = (h.get('/v1/changes?since=1', waiter).body as ChangesResponse).events;
    expect(events.some((e) => e.type === 'menu.updated')).toBe(true);
    expect(h.post('/v1/menu-items/mi-osh/stop', cook, { stopped: false }).status).toBe(200);
    const again = h.post(`/v1/orders/${order.id}/items`, waiter, { client_ref: 'r2', items: [{ portion_id: portion('mi-osh'), qty: 1 }] });
    expect(again.status).toBe(200);
  });

  it('lists the stations a tablet can pick, salads apart from the oshpaz', () => {
    const h = setup();
    const auth = h.login(h.pair(), DEMO_PINS.cook);
    const ids = (h.get('/v1/stations', auth).body as import('../contract').StationsResponse).stations.map((s) => s.id);
    expect(ids).toEqual(['oshxona', 'salat', 'kabob', 'tandir', 'bar']);
    const queue = h.get('/v1/kitchen/queue?station=salat', auth);
    expect(queue.status).toBe(200);
    expect((queue.body as QueueResponse).items.every((i) => i.station === 'salat')).toBe(true);
  });

  it('signs in a salatchi with her station and a manager who may take any status step', () => {
    const h = setup();
    const device = h.pair();
    const salad = h.post('/v1/auth/pin', { 'X-Device': device }, { pin: DEMO_PINS.salad }).body as PinResponse;
    expect(salad.staff).toMatchObject({ role: 'cook', station: 'salat' });
    const manager = h.post('/v1/auth/pin', { 'X-Device': device }, { pin: DEMO_PINS.manager }).body as PinResponse;
    expect(manager.staff.role).toBe('manager');
    const waiter = h.login(device, DEMO_PINS.waiter);
    const order = openWithItems(h, waiter);
    const mgr = { 'X-Device': device, Authorization: `Bearer ${manager.token}` };
    expect(status(h, mgr, order.items[0]?.id ?? '', 'started').status).toBe(200);
  });
});

describe('demo «Zagotovka»', () => {
  type Products = { items: { name: string; unit: string; last_price?: number }[] };
  type Saved = { batch: { pieces: number; total_cost?: number; lines: { name: string; unit_price?: number }[] }; stock: { start: number } };

  it('gives the shashlikchi a product list to pick from, and yesterday\'s Jigar kabob batch as the form', () => {
    const h = setup();
    const cook = h.login(h.pair(), DEMO_PINS.kabob);
    const list = h.get('/v1/stock-items', cook).body as Products;
    expect(list.items.length).toBeGreaterThan(5);
    expect(list.items.every((p) => p.last_price === undefined)).toBe(true); // a cook gets no money keys
    const template = h.get('/v1/batches/template?menu_item_id=mi-jigar', cook).body as { template: { lines: { name: string }[] } | null };
    expect(template.template?.lines.map((l) => l.name)).toEqual(['Jigar', 'Dumba yogʻi', 'Piyoz']);
  });

  it("adds a batch's pieces to today's «bor son», once per client_ref, and lists it today", () => {
    const h = setup();
    const cook = h.login(h.pair(), DEMO_PINS.kabob);
    const body = { client_ref: 'b-1', menu_item_id: 'mi-jigar', pieces: 30, lines: [{ name: 'Jigar', unit: 'kg', qty_milli: 4_500 }] };
    const first = h.post('/v1/batches', cook, body);
    expect(first.status).toBe(200);
    expect((first.body as Saved).stock.start).toBe(70); // the seed's 40 + 30
    expect((h.post('/v1/batches', cook, body).body as Saved).stock.start).toBe(70); // a retry adds nothing
    expect((h.get('/v1/batches', cook).body as { batches: unknown[] }).batches).toHaveLength(1);
  });

  it('refuses what the kassa refuses: a cook\'s price, another unit for a known product, a waiter', () => {
    const h = setup();
    const device = h.pair();
    const cook = h.login(device, DEMO_PINS.kabob);
    const line = (extra: object) => ({ client_ref: 'b-2', menu_item_id: 'mi-jigar', pieces: 5, lines: [{ name: 'Jigar', unit: 'kg', qty_milli: 1_000, ...extra }] });
    expect(errorCode(h.post('/v1/batches', cook, line({ unit_price: 1 })))).toBe('price_not_allowed');
    expect(h.post('/v1/batches', cook, line({ unit: 'dona' })).status).toBe(400);
    expect(h.get('/v1/stock-items', h.login(device, DEMO_PINS.waiter)).status).toBe(403);
  });

  it('shows the manager the cost from the zakupka prices', () => {
    const h = setup();
    const manager = h.login(h.pair(), DEMO_PINS.manager);
    const saved = h.post('/v1/batches', manager, { client_ref: 'b-3', menu_item_id: 'mi-jigar', pieces: 10, lines: [{ name: 'Jigar', unit: 'kg', qty_milli: 2_000 }] });
    expect((saved.body as Saved).batch.total_cost).toBe(120_000); // 2 kg × 60 000
  });
});

describe('demo «Zakupka» (kassa 0.1.11)', () => {
  type Day = { date: string; total: number; purchases: { id: string; name: string; total: number; unit_price: number; voided: boolean; note: string }[] };

  it("lists this morning's purchases with the day total, for the manager only", () => {
    const h = setup();
    const device = h.pair();
    const day = h.get('/v1/purchases', h.login(device, DEMO_PINS.manager)).body as Day;
    expect(day.purchases.map((p) => p.name)).toEqual(['Piyoz', 'Mol goʻshti']);
    expect(day.total).toBe(1_260_000);
    expect(h.get('/v1/purchases', h.login(device, DEMO_PINS.kabob)).status).toBe(403); // a cook does not buy
  });

  it('records a new product once per client_ref, prices it for the next batch and puts it on the cooks\' list', () => {
    const h = setup();
    const device = h.pair();
    const manager = h.login(device, DEMO_PINS.manager);
    const body = { client_ref: 'pu-1', name: 'Pomidor', unit: 'kg', qty_milli: 3_000, total: 100_000, supplier: 'Ali aka' };
    const saved = (h.post('/v1/purchases', manager, body).body as { purchase: Day['purchases'][number] }).purchase;
    expect(saved).toMatchObject({ unit_price: 33_333, total: 100_000, note: 'Sotuvchi: Ali aka' }); // the contract's rounding
    h.post('/v1/purchases', manager, body); // a retry adds nothing
    expect((h.get('/v1/purchases', manager).body as Day).total).toBe(1_360_000);
    const cookList = h.get('/v1/stock-items', h.login(device, DEMO_PINS.kabob)).body as { items: { name: string }[] };
    expect(cookList.items.map((p) => p.name)).toContain('Pomidor');
  });

  it('refuses what the kassa refuses and cancels only today, with a reason, out of the total', () => {
    const h = setup();
    const device = h.pair();
    const manager = h.login(device, DEMO_PINS.manager);
    expect(h.post('/v1/purchases', manager, { stock_item_id: 'pr-1', name: 'X', unit: 'kg', qty_milli: 1, unit_price: 1 }).status).toBe(400);
    expect(h.post('/v1/purchases', manager, { stock_item_id: 'pr-1', qty_milli: 1_000, unit_price: 1, total: 1 }).status).toBe(400);
    expect(h.post('/v1/purchases', manager, { name: 'mol goʻshti', unit: 'dona', qty_milli: 1_000, unit_price: 1 }).status).toBe(400);
    expect(errorCode(h.post('/v1/purchases/pu-seed-1/void', manager, { reason: ' ' }))).toBe('reason_required');
    expect((h.post('/v1/purchases/pu-seed-1/void', manager, { reason: 'narx xato' }).body as { purchase: { voided: boolean } }).purchase.voided).toBe(true);
    expect((h.get('/v1/purchases', manager).body as Day).total).toBe(120_000);
    // Next day: yesterday's purchase can no longer be cancelled from the phone (the kassa screen still can).
    h.advance(24 * 60 * MINUTE);
    expect(errorCode(h.post('/v1/purchases/pu-seed-2/void', h.login(device, DEMO_PINS.manager), { reason: 'kech' }))).toBe('not_today');
  });
});


describe('demo camera device (kassa 0.1.5: pairs as kind "camera", pushes alerts)', () => {
  // Lets the mock server raise a real «ofitsiant kelmadi» so the app's notification → signal page can be tried on a phone.
  it('stores a pushed alert once, puts it in the feed for the heads-up, and lists it for managers', () => {
    const h = setup();
    const manager = h.login(h.pair(), DEMO_PINS.manager);
    const since = (h.get('/v1/changes?since=0', manager).body as ChangesResponse).seq;
    const camera = (h.post('/v1/devices/pair', {}, { code: DEMO_PAIRING_CODE, name: 'Kamera', kind: 'camera' }).body as PairResponse).device_token;
    const alert = { id: 'cam-1', kind: 'table_unattended', level: 'warn', table: 'Stol 06', title: 'Stol 06: 3 daqiqa', text: 'x', clip_url: null };
    expect(h.post('/v1/alerts', { 'X-Device': camera }, alert).status).toBe(200);
    expect(h.post('/v1/alerts', { 'X-Device': camera }, alert).status).toBe(200);
    const feed = (h.get(`/v1/changes?since=${since}`, manager).body as ChangesResponse).events.filter((e) => e.type === 'alert.created');
    expect(feed.map((e) => e.data)).toEqual([{ id: 'cam-1', kind: 'table_unattended', level: 'warn', table: 'Stol 06' }]);
    const listed = (h.get('/v1/alerts', manager).body as { alerts: { id: string }[] }).alerts.filter((a) => a.id === 'cam-1');
    expect(listed).toHaveLength(1);
  });

  it('can do nothing else: no menu, no orders, no staff login', () => {
    const h = setup();
    const camera = (h.post('/v1/devices/pair', {}, { code: DEMO_PAIRING_CODE, name: 'Kamera', kind: 'camera' }).body as PairResponse).device_token;
    expect(errorCode(h.get('/v1/menu', { 'X-Device': camera }))).toBe('device_kind');
    expect(errorCode(h.post('/v1/auth/pin', { 'X-Device': camera }, { pin: DEMO_PINS.manager }))).toBe('device_kind');
  });
});

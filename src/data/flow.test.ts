/**
 * The whole service loop through the app's own API client: waiter opens a table and sends dishes → kitchen starts and
 * readies them → the waiter's live feed announces "ready" → waiter serves.
 *
 * By default it runs against the in-app demo engine. Point it at a real server over HTTP to check the contract:
 *   POS_URL=http://127.0.0.1:7071 npx jest src/data/flow      (mock server; pairing code / PINs default to the demo's)
 *   POS_URL=http://127.0.0.1:7070 POS_CODE=<kassa code> POS_WAITER_PIN=.. POS_COOK_PIN=.. npx jest src/data/flow
 * Station sales also use POS_STATION_COOK_PIN (a somsachi; a cook without station works too) and POS_VOID_PIN
 * (cashier, manager or director); calls and camera alerts POS_BOSS_PIN (manager or director). Against a real kassa the
 * test pairs a guest tablet and a camera itself to press the call and push the alert. Staff management uses
 * POS_ADMIN_PIN (the director; a new kassa's is 0000).
 */
import { createApi } from './api';
import { ZAGOTOVKA_STATIONS, formFromTemplate, toBatchRequest } from './batches';
import { emptyPurchase, pickListed, startNew, toPurchaseRequest } from './purchases';
import { bronDays } from './bron';
import { callsToRing, newlyReady, nextCursor, seatedForMe } from './changes';
import type { Table } from './contract';
import { localDay } from './control';
import { DEMO_PAIRING_CODE, DEMO_PINS, createEngine } from './demo/engine';
import { hasStopList } from './menu';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';

import { ApiError, type Transport } from './http';
import { markReady } from './kitchen';
import { kassaAtLeast, MENU_DEVICE_SINCE, OTKAZ_SINCE, SERVE_ANY_SINCE } from './version';
import { previousDay, toSpisatRequest } from './spisat';
import { toCountRequest } from './ombor';

const url = process.env.POS_URL;
const engine = createEngine();
/** jest-expo replaces fetch with a stub, so the HTTP variant talks through node:http directly. */
const httpTransport =
  (base: string): Transport =>
  (req) =>
    new Promise((resolve, reject) => {
      const payload = req.body === undefined ? undefined : JSON.stringify(req.body);
      const r = request(`${base}${req.path}`, { method: req.method, headers: { ...req.headers, 'Content-Type': 'application/json' } }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({ status: res.statusCode ?? 0, body: text ? JSON.parse(text) : null });
        });
      });
      r.on('error', reject);
      if (payload) r.write(payload);
      r.end();
    });
const transport: Transport = url ? httpTransport(url) : async (req) => engine.handle(req);
const code = process.env.POS_CODE ?? DEMO_PAIRING_CODE;
const waiterPin = process.env.POS_WAITER_PIN ?? DEMO_PINS.waiter;
const cookPin = process.env.POS_COOK_PIN ?? DEMO_PINS.cook;
const stationCookPin = process.env.POS_STATION_COOK_PIN ?? DEMO_PINS.somsa;
const voidPin = process.env.POS_VOID_PIN ?? DEMO_PINS.manager;
const bossPin = process.env.POS_BOSS_PIN ?? DEMO_PINS.manager;
const adminPin = process.env.POS_ADMIN_PIN ?? DEMO_PINS.admin;

/**
 * Kassa 0.1.15: one pairing code pairs one device, then 409 `code_used`, and the dev pos-server logs every new code.
 * Give that log as POS_CODE_LOG: each pairing takes the newest code there, and after a `code_used` waits for the next
 * one. An older kassa (or the demo) keeps one code, so the same helper works everywhere.
 */
const codeLog = process.env.POS_CODE_LOG;
// A dev pos-server writes each new code up to ~1 s after a pairing: a test that pairs 3–4 devices needs more than 5 s.
if (codeLog) jest.setTimeout(30_000);
const latestCode = (): string => (codeLog ? readFileSync(codeLog, 'utf8').match(/pairing_code=\d+/g)?.at(-1)?.split('=')[1] : undefined) ?? code;

async function withCode<T>(pair: (code: string) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    const current = latestCode();
    try {
      return await pair(current);
    } catch (error) {
      if (!codeLog || attempt >= 5 || !(error instanceof ApiError && error.code === 'code_used')) throw error;
      for (let wait = 0; wait < 30 && latestCode() === current; wait += 1) await new Promise((done) => setTimeout(done, 200));
    }
  }
}

async function signIn(pin: string, kind: 'phone' | 'tablet') {
  const bare = createApi(transport, {});
  const { device_token } = await withCode((c) => bare.pair(c, `jest ${kind}`, kind));
  const session = await createApi(transport, { device: device_token }).pin(pin);
  return { api: createApi(transport, { device: device_token, token: session.token }), staff: session.staff, device: device_token, token: session.token };
}

it('runs the service loop end to end without duplicates', async () => {
  const waiter = await signIn(waiterPin, 'phone');
  const cook = await signIn(cookPin, 'tablet');
  expect(waiter.staff.role).toBe('waiter');
  expect(cook.staff.role).toBe('cook');

  // Waiter: a free table, opened for 3 guests.
  const zones = (await waiter.api.tables()).zones;
  const free = zones.flatMap((z) => z.tables).find((t: Table) => t.open_order === null);
  expect(free).toBeDefined();
  const order = await waiter.api.openOrder(free!.id, 3);
  await expect(waiter.api.openOrder(free!.id, 2)).rejects.toMatchObject({ code: 'table_busy', body: { order_id: order.id } });

  // Waiter: two dishes, sent twice with the same client_ref (double tap / retry) → one set in the kitchen.
  const menu = await waiter.api.menu();
  const dishes = menu.categories.flatMap((c) => c.items).filter((i) => i.active).slice(0, 2);
  const request = { client_ref: `flow-${Date.now()}`, items: dishes.map((d) => ({ portion_id: d.portions[0]!.id, qty: 2, comment: 'achchiq emas' })) };
  const first = await waiter.api.addItems(order.id, request);
  const again = await waiter.api.addItems(order.id, request);
  expect(again.items.map((i) => i.id)).toEqual(first.items.map((i) => i.id));
  expect(first.items.filter((i) => i.status === 'new')).toHaveLength(2);

  // The waiter's live feed starts from the current seq (contract: since=0 returns only seq).
  const start = await waiter.api.changes(0);
  expect(start.events).toEqual([]);
  const mine = new Set((await waiter.api.myOrders()).orders.map((o) => o.id));
  expect(mine.has(order.id)).toBe(true);

  // Kitchen: the dishes are in the queue once. A waiter cannot start a dish. A kassa before 0.1.14 refuses new → ready
  // in one step, so the phone's only button «Tayyor» takes both; pressed again on the stale card it does nothing, no
  // error. Kassa 0.1.14 takes new → ready directly; «Tayyor» still works the same there.
  const queue = (await cook.api.queue('all')).items.filter((i) => i.order_id === order.id);
  expect(queue).toHaveLength(2);
  const [dish] = queue;
  await expect(waiter.api.setItemStatus(dish!.id, { status: 'started' })).rejects.toMatchObject({ status: 403 });
  if (!kassaAtLeast((await cook.api.health()).version, '0.1.14')) {
    await expect(cook.api.setItemStatus(dish!.id, { status: 'ready' })).rejects.toMatchObject({ status: 409, code: 'bad_transition' });
  }
  await markReady(cook.api, dish!);
  await markReady(cook.api, dish!);
  expect((await cook.api.queue('all')).items.find((i) => i.id === dish!.id)?.status).toBe('ready');

  // Waiter: the feed carries the ready event for my order → announced exactly once.
  const feed = await waiter.api.changes(start.seq);
  expect(nextCursor(start.seq, feed).since).toBeGreaterThan(start.seq);
  const ready = newlyReady(feed.events, mine, new Set());
  expect(ready.map((i) => i.id)).toEqual([dish!.id]);
  expect(newlyReady(feed.events, mine, new Set([dish!.id]))).toEqual([]);

  // Waiter serves it; the other dish (still new) can be voided with a reason, not without.
  const served = await waiter.api.setItemStatus(dish!.id, { status: 'served' });
  expect(served.items.find((i) => i.id === dish!.id)?.status).toBe('served');
  const other = queue[1]!;
  await expect(waiter.api.setItemStatus(other.id, { status: 'void', reason: '' })).rejects.toBeInstanceOf(ApiError);
  const voided = await waiter.api.setItemStatus(other.id, { status: 'void', reason: 'mehmon fikridan qaytdi' });
  expect(voided.items.find((i) => i.id === other.id)?.status).toBe('void');
});

it('stop-list: a sold-out dish stays listed but cannot be ordered, then comes back (kassa 0.1.3)', async () => {
  const waiter = await signIn(waiterPin, 'phone');
  const cook = await signIn(cookPin, 'tablet');
  const menu = await waiter.api.menu();
  if (!hasStopList(menu)) {
    // Kassa 0.1.2: no stop-list and no station list — the app hides the toggle and uses its own station names.
    await expect(cook.api.stations()).rejects.toMatchObject({ status: 404 });
    return;
  }
  const stations = (await cook.api.stations()).stations.map((s) => s.id);
  expect(stations).toEqual(expect.arrayContaining(['oshxona', 'salat', 'kabob', 'tandir', 'bar']));

  const dish = menu.categories.flatMap((c) => c.items).find((i) => i.active && i.portions.length > 0)!;
  await expect(waiter.api.setStopped(dish.id, true)).rejects.toMatchObject({ status: 403 });
  const stopped = await cook.api.setStopped(dish.id, true);
  expect(stopped).toMatchObject({ id: dish.id, stopped: true });
  expect(stopped.version).toBeGreaterThan(menu.version);
  // Still in the menu (the waiter sees it greyed), but no longer orderable.
  const listed = (await waiter.api.menu()).categories.flatMap((c) => c.items).find((i) => i.id === dish.id);
  expect(listed).toMatchObject({ stopped: true, active: false });

  const free = (await waiter.api.tables()).zones.flatMap((z) => z.tables).find((t: Table) => t.open_order === null)!;
  const order = await waiter.api.openOrder(free.id, 1);
  const line = { portion_id: dish.portions[0]!.id, qty: 1, comment: '' };
  await expect(waiter.api.addItems(order.id, { client_ref: `stop-${Date.now()}`, items: [line] })).rejects.toMatchObject({
    status: 409,
    code: 'item_stopped',
  });

  await cook.api.setStopped(dish.id, false);
  const back = await waiter.api.addItems(order.id, { client_ref: `back-${Date.now()}`, items: [line] });
  expect(back.items.some((i) => i.portion_id === line.portion_id && i.status === 'new')).toBe(true);
});

it('station sales: «bor son» counts waiter orders and takeaway sales (below zero since 0.1.12), a void gives pieces back (kassa 0.1.5)', async () => {
  const waiter = await signIn(waiterPin, 'phone');
  const seller = await signIn(stationCookPin, 'phone');
  const stock = await seller.api.stock('all').catch((error: unknown) => error);
  if (stock instanceof ApiError) {
    // Kassa before 0.1.5: no «Sotuv» — the app hides the screen.
    expect(stock.status).toBe(404);
    return;
  }
  const items = (await waiter.api.menu()).categories.flatMap((c) => c.items).filter((i) => i.active && i.portions.length > 0);
  const own = seller.staff.station ?? 'tandir';
  const dish = items.find((i) => i.station === own) ?? items[0]!;
  const portion = dish.portions[0]!;
  const rowOf = async () => (await seller.api.stock(dish.station)).items.find((i) => i.menu_item_id === dish.id)!;

  // Only the station (or the till) enters «bor son»; a somsachi cannot touch the shashlikchi's dishes.
  await expect(waiter.api.setStock({ menu_item_id: dish.id, qty: 3, mode: 'set' })).rejects.toMatchObject({ status: 403 });
  const foreign = items.find((i) => i.station !== dish.station);
  if (seller.staff.station && foreign) {
    await expect(seller.api.setStock({ menu_item_id: foreign.id, qty: 3, mode: 'set' })).rejects.toMatchObject({ status: 403 });
  }
  // «Hozir 3 ta bor»: whatever was sold earlier today, 3 are left now.
  const set = await seller.api.setStock({ menu_item_id: dish.id, qty: 3, mode: 'set' });
  expect(set).toMatchObject({ tracked: true, remaining: 3 });

  // Takeaway: 2 pieces with a discount; the money kept may be less than the list price, never more.
  const total = 2 * portion.price;
  const ref = `sale-${Date.now()}`;
  const body = { client_ref: ref, items: [{ portion_id: portion.id, qty: 2 }], paid: total - 1000 };
  await expect(seller.api.sell({ ...body, client_ref: `${ref}-x`, paid: total + 1 })).rejects.toMatchObject({ status: 400 });
  const sale = await seller.api.sell(body);
  expect(sale).toMatchObject({ total, paid: total - 1000, voided_at: null });
  expect(sale.lines[0]).toMatchObject({ menu_item_id: dish.id, qty: 2, remaining: 1 });
  // A retry (same client_ref) is the same sale: no second decrement.
  expect((await seller.api.sell(body)).id).toBe(sale.id);
  expect((await rowOf()).remaining).toBe(1);

  // The waiter orders more than is left. Up to kassa 0.1.11 the whole batch is refused and nothing is taken; since 0.1.12
  // it goes through (a dish is never refused for the count) and the count goes below zero, «zagotovka yozilmagan: -1»;
  // the waiter's void gives the pieces back.
  const free = (await waiter.api.tables()).zones.flatMap((z) => z.tables).find((t: Table) => t.open_order === null)!;
  const order = await waiter.api.openOrder(free.id, 1);
  const line = { portion_id: portion.id, qty: 1, comment: '' };
  const over = { client_ref: `oos-${Date.now()}`, items: [line, line] };
  if (kassaAtLeast((await waiter.api.health()).version, '0.1.12')) {
    const oversold = await waiter.api.addItems(order.id, over);
    expect((await rowOf()).remaining).toBe(-1);
    const extra = oversold.items.filter((i) => i.portion_id === line.portion_id && i.status === 'new');
    expect(extra).toHaveLength(2);
    await Promise.all(extra.map((i) => waiter.api.setItemStatus(i.id, { status: 'void', reason: 'koʻp yozildi' })));
  } else {
    await expect(waiter.api.addItems(order.id, over)).rejects.toMatchObject({ status: 409, code: 'out_of_stock' });
  }
  expect((await rowOf()).remaining).toBe(1);
  await waiter.api.addItems(order.id, { client_ref: `last-${Date.now()}`, items: [line] });
  expect(await rowOf()).toMatchObject({ remaining: 0, takeaway: expect.any(Number) });

  // A sale typed by mistake: only the till voids it, with a reason; the pieces come back.
  const voider = await signIn(voidPin, 'phone');
  await expect(seller.api.voidSale(sale.id, 'xato')).rejects.toMatchObject({ status: 403 });
  await expect(voider.api.voidSale(sale.id, ' ')).rejects.toMatchObject({ status: 400, code: 'reason_required' });
  const voided = await voider.api.voidSale(sale.id, 'xato kiritildi');
  expect(voided.voided_at).not.toBeNull();
  expect((await rowOf()).remaining).toBe(2);
  const listed = (await seller.api.sales(dish.station)).sales.find((x) => x.id === sale.id);
  expect(listed?.void_reason).toBe('xato kiritildi');

  // Evening count: 1 piece really left against 2 in the program → 1 missing.
  expect(await seller.api.countStock({ menu_item_id: dish.id, actual: 1 })).toMatchObject({ counted: 1, diff: -1 });
  // Clearing the «bor son» lifts the limit again (an untracked dish behaves as before 0.1.5).
  expect(await seller.api.setStock({ menu_item_id: dish.id, qty: 0, mode: 'clear' })).toMatchObject({ tracked: false, remaining: null });
  await waiter.api.addItems(order.id, { client_ref: `free-${Date.now()}`, items: [{ ...line, qty: 5 }] });
});

it('«Zagotovka»: a batch adds its pieces to «bor son» once, a cook sends and sees no money (kassa 0.1.7)', async () => {
  const cook = await signIn(stationCookPin, 'phone');
  const listed = await cook.api.batches().catch((error: unknown) => error);
  if (listed instanceof ApiError) {
    // Kassa before 0.1.7: no «Zagotovka» — the app hides it; «+N» in «Sotuv» stays for the cashier, manager, director.
    expect(listed.status).toBe(404);
    await expect(cook.api.products()).rejects.toMatchObject({ status: 404 }); // the app's probe sees the same
    return;
  }
  const waiter = await signIn(waiterPin, 'phone');
  const boss = await signIn(adminPin, 'phone');
  const items = (await waiter.api.menu()).categories.flatMap((c) => c.items);
  const dish = items.find((i) => i.station === (cook.staff.station ?? 'tandir')) ?? items[0]!;
  const rowOf = async () => (await cook.api.stock(dish.station)).items.find((i) => i.menu_item_id === dish.id)!;
  // Pieces on hand after the batch: +40 on top of what is left, or 40 when the dish had no «bor son» today (an
  // untracked dish may already have gone to tables; the kassa counts those into `start`, like `set`).
  const before = await rowOf();
  const onHand = (before.tracked ? (before.remaining ?? 0) : 0) + 40;
  const ref = `batch-${Date.now()}`;
  const body = {
    client_ref: ref,
    menu_item_id: dish.id,
    pieces: 40,
    lines: [
      { name: 'Jest mol goshti', unit: 'kg', qty_milli: 4_800 },
      { name: 'Jest piyoz', unit: 'kg', qty_milli: 1_250 },
    ],
  };

  // A waiter never records a batch; a cook may not type a price (the kassa takes the latest zakupka).
  await expect(waiter.api.saveBatch({ ...body, client_ref: `${ref}-w` })).rejects.toMatchObject({ status: 403 });
  const priced = { ...body, client_ref: `${ref}-p`, lines: [{ ...body.lines[0]!, unit_price: 95_000 }] };
  await expect(cook.api.saveBatch(priced)).rejects.toMatchObject({ status: 400, code: 'price_not_allowed' });
  if (cook.staff.station) {
    const foreign = items.find((i) => i.station !== cook.staff.station);
    if (foreign) await expect(cook.api.saveBatch({ ...body, client_ref: `${ref}-f`, menu_item_id: foreign.id })).rejects.toMatchObject({ status: 403 });
  }

  // One call: the batch is saved AND its pieces join today's «bor son»; the cook's copy carries no money keys at all.
  const saved = await cook.api.saveBatch(body);
  expect(saved.batch).toMatchObject({ menu_item_id: dish.id, pieces: 40 });
  expect(saved.batch).not.toHaveProperty('total_cost');
  expect(saved.batch.lines[0]).not.toHaveProperty('unit_price');
  expect(saved.stock).toMatchObject({ tracked: true, remaining: onHand });
  // The phone lost the answer and sent again with the same client_ref: the same batch, nothing added twice.
  expect((await cook.api.saveBatch(body)).batch.id).toBe(saved.batch.id);
  expect((await rowOf()).remaining).toBe(onHand);
  // A known product keeps its unit: «Jest piyoz» in kg cannot come back as dona.
  const wrongUnit = { ...body, client_ref: `${ref}-u`, lines: [{ ...body.lines[1]!, unit: 'dona' }] };
  await expect(cook.api.saveBatch(wrongUnit)).rejects.toMatchObject({ status: 400 });

  // The next batch of this dish opens with this one; the product list knows the new names (and their units).
  const { template } = await cook.api.batchTemplate(dish.id);
  expect(template).toMatchObject({ menu_item_id: dish.id, pieces: 40 });
  expect(template?.lines.map((l) => [l.name, l.unit, l.qty_milli])).toEqual([['Jest mol goshti', 'kg', 4_800], ['Jest piyoz', 'kg', 1_250]]);
  const products = (await cook.api.products()).items;
  expect(products.find((p) => p.name === 'Jest piyoz')).toMatchObject({ unit: 'kg' });
  expect(products.some((p) => 'last_price' in p)).toBe(false);
  // The phone's own path (owner 2026-12-10: products only from this list): the last batch opens as list items, the
  // request built from them is accepted as is, and a name that is not on the list never leaves the phone.
  const form = formFromTemplate(template, products);
  expect(form.lines.map((l) => l.name)).toEqual(['Jest mol goshti', 'Jest piyoz']);
  const fromList = toBatchRequest({ menuItemId: dish.id, pieces: '5', lines: form.lines }, `${ref}-list`, false, products);
  expect(fromList).not.toBeNull();
  expect((await cook.api.saveBatch(fromList!)).batch.lines.map((l) => l.name)).toEqual(['Jest mol goshti', 'Jest piyoz']);
  const unlisted = [{ name: 'Roʻyxatda yoʻq', unit: 'kg', qty: '1', price: '' }];
  expect(toBatchRequest({ menuItemId: dish.id, pieces: '5', lines: unlisted }, `${ref}-x`, false, products)).toBeNull();

  // Today's list: the cook sees the batch without cost, the director sees the cost.
  expect((await cook.api.batches()).batches.find((b) => b.id === saved.batch.id)).not.toHaveProperty('total_cost');
  expect((await boss.api.batches()).batches.find((b) => b.id === saved.batch.id)).toHaveProperty('total_cost');
});

/**
 * A guest tablet or a camera: paired with the same code, it calls with its device token alone. Only a real kassa
 * pairs them; the demo/mock server says 400 (null here) and the test uses its seeded call and alerts instead — a
 * real kassa has no seed, so a broken kiosk pairing there still fails below.
 */
async function device(kind: 'kiosk' | 'camera') {
  if (!url) return null;
  const paired = await withCode(async (c) => {
    const answer = await transport({ method: 'POST', path: '/v1/devices/pair', headers: {}, body: { code: c, name: `jest ${kind}`, kind } });
    if (answer.status === 409) throw new ApiError(409, answer.body as ConstructorParameters<typeof ApiError>[1]);
    return answer;
  });
  if (paired.status === 400) return null;
  const token = (paired.body as { device_token: string }).device_token;
  return (path: string, body: unknown) => transport({ method: 'POST', path, headers: { 'X-Device': token }, body });
}

it('a guest call rings the waiters until one marks it done; the manager acks a camera alert (kassa 0.1.5–0.1.6)', async () => {
  const waiter = await signIn(waiterPin, 'phone');
  const cook = await signIn(cookPin, 'tablet');
  const boss = await signIn(bossPin, 'phone');

  const before = await waiter.api.openCalls().catch((error: unknown) => error);
  if (before instanceof ApiError) {
    expect(before.status).toBe(404); // kassa before 0.1.6: no calls, the app shows none
  } else {
    const start = (await waiter.api.changes(0)).seq;
    const kiosk = await device('kiosk');
    if (kiosk) {
      const free = (await waiter.api.tables()).zones.flatMap((z) => z.tables).find((t: Table) => t.open_order === null)!;
      expect((await kiosk('/v1/calls', { table_id: free.id, kind: 'bill' })).status).toBe(200);
    }
    const open = (await waiter.api.openCalls()).calls;
    const call = open[open.length - 1]!;
    expect(call.status).toBe('open');
    if (kiosk) {
      // No order at that table → every waiter's phone rings for it.
      const events = (await waiter.api.changes(start)).events;
      expect(callsToRing(events, waiter.staff.id, new Set()).map((c) => c.id)).toContain(call.id);
    }
    await expect(cook.api.callDone(call.id)).rejects.toMatchObject({ status: 403 });
    expect(await waiter.api.callDone(call.id)).toMatchObject({ id: call.id, status: 'done', done_by_name: waiter.staff.name });
    expect((await waiter.api.openCalls()).calls.some((c) => c.id === call.id)).toBe(false);
  }

  const alerts = await boss.api.alerts().catch((error: unknown) => error);
  if (alerts instanceof ApiError) {
    expect(alerts.status).toBe(404);
    return;
  }
  await expect(waiter.api.alerts()).rejects.toMatchObject({ status: 403 }); // alerts are not for waiters
  const camera = await device('camera');
  if (camera) {
    const pushed = await camera('/v1/alerts', {
      id: `jest-${Date.now()}`, at: new Date().toISOString(), kind: 'table_unattended', level: 'alarm', zone: 'Zal',
      table: '3', camera: 'C1', title: '3-stol: 12 daqiqa kutish', text: 'jest', clip_url: null,
    });
    expect(pushed.status).toBe(200);
  }
  const day = await boss.api.alerts();
  const unacked = day.alerts.find((a) => a.acked_at === null)!;
  const acked = await boss.api.ackAlert(unacked.id);
  expect(acked).toMatchObject({ id: unacked.id, acked_by: boss.staff.name });
  expect((await boss.api.alerts()).unacked).toBe(day.unacked - 1);

  const today = localDay();
  const ratings = await boss.api.ratings(today, today).catch((error: unknown) => {
    if (error instanceof ApiError) return error;
    throw error;
  });
  if (ratings instanceof ApiError) {
    expect(ratings.status).toBe(404);
    return;
  }
  await expect(waiter.api.ratings(today, today)).rejects.toMatchObject({ status: 403 });
  expect(ratings.avg).toHaveProperty('overall');
});

const randomPin = () => String(10_000_000 + Math.floor(Math.random() * 89_999_999));

it('the director adds a manager, who adds kitchen staff only; a switched-off person is signed out (kassa 0.1.5)', async () => {
  const admin = await signIn(adminPin, 'phone');
  const listed = await admin.api.staff().catch((error: unknown) => {
    if (error instanceof ApiError) return error;
    throw error;
  });
  if (listed instanceof ApiError) {
    expect(listed.status).toBe(404); // older kassa: staff are managed in the kassa only
    return;
  }
  expect(listed.staff.every((row) => !('pin' in row))).toBe(true); // no PIN ever leaves the kassa

  const managerPin = randomPin();
  const hired = await admin.api.addStaff({ name: 'Jest menejer', role: 'manager', station: null, pin: managerPin, active: true });
  const manager = await signIn(managerPin, 'phone');
  expect(manager.staff.role).toBe('manager');

  const cookPin2 = randomPin();
  const added = await manager.api.addStaff({ name: 'Jest somsachi', role: 'cook', station: 'tandir', pin: cookPin2, active: true });
  expect(added.staff).toMatchObject({ role: 'cook', station: 'tandir', active: true });
  // A manager never hires a manager; a cashier only on the ladder of kassa 0.1.20 (health `role_ladder` 2, owner
  // 2026-12-20), never before it. Two people can never share a PIN.
  const ladder = (await manager.api.health()).role_ladder ?? 1;
  await expect(manager.api.addStaff({ name: 'X', role: 'manager', station: null, pin: randomPin(), active: true })).rejects.toMatchObject({ status: 403 });
  const cashier = manager.api.addStaff({ name: 'X', role: 'cashier', station: null, pin: randomPin(), active: true });
  if (ladder >= 2) await expect(cashier).resolves.toMatchObject({ staff: { role: 'cashier' } });
  else await expect(cashier).rejects.toMatchObject({ status: 403 });
  await expect(manager.api.addStaff({ name: 'Y', role: 'waiter', station: null, pin: cookPin2, active: true })).rejects.toMatchObject({ status: 409, code: 'pin_taken' });

  const cook = await signIn(cookPin2, 'phone');
  expect(cook.staff.station).toBe('tandir');
  await expect(cook.api.staff()).rejects.toMatchObject({ status: 403 });
  // A station cook keeps only their own station's «bor son» (kassa 0.1.5 with Sotuv; older: 404).
  const other = (await cook.api.menu()).categories.flatMap((c) => c.items).find((i) => i.station !== 'tandir')!;
  const foreign = await cook.api.setStock({ menu_item_id: other.id, qty: 5, mode: 'set' }).catch((error: unknown) => error);
  if (!(foreign instanceof ApiError && foreign.status === 404)) expect(foreign).toMatchObject({ status: 403 });
  // Switched off (empty PIN keeps the old one): their session stops at the next request.
  await manager.api.editStaff(added.staff.id, { name: 'Jest somsachi', role: 'cook', station: 'tandir', pin: '', active: false });
  await expect(cook.api.menu()).rejects.toMatchObject({ status: 401 });
  // Leave no working test manager behind on a real kassa.
  await admin.api.editStaff(hired.staff.id, { name: 'Jest menejer', role: 'manager', station: null, pin: '', active: false });
  await expect(manager.api.staff()).rejects.toMatchObject({ status: 401 });
});

it('Telegram code login works next to the PIN, or is simply absent (kassa 0.1.5)', async () => {
  const bare = createApi(transport, {});
  const { device_token } = await withCode((c) => bare.pair(c, 'jest otp', 'phone'));
  const device = createApi(transport, { device: device_token });
  const list = await device.loginStaff().catch((error: unknown) => {
    if (error instanceof ApiError) return error;
    throw error;
  });
  if (list instanceof ApiError) {
    expect(list.status).toBe(404); // older kassa: PIN only
    return;
  }
  const linked = list.staff.find((p) => p.telegram);
  if (!list.telegram || !linked) {
    // No bot on this kassa (or nobody linked): asking for a code says so, the PIN still works.
    if (list.staff[0]) await expect(device.otpRequest(list.staff[0].id)).rejects.toBeInstanceOf(ApiError);
    return;
  }
  expect(await device.otpRequest(linked.id)).toMatchObject({ sent: true });
  await expect(device.otpVerify(linked.id, '000000')).rejects.toMatchObject({ status: 401 });
  if (!url) {
    const result = await device.otpVerify(linked.id, '123456'); // the demo's code
    expect(result.staff.id).toBe(linked.id);
    expect(result.token).toBeTruthy();
  }
});

it("the director's daily report: manager and director read it, only the director moves the late limits (kassa 0.1.6)", async () => {
  const boss = await signIn(bossPin, 'phone');
  const first = await boss.api.dailyReport(localDay()).catch((error: unknown) => {
    if (error instanceof ApiError) return error;
    throw error;
  });
  if (first instanceof ApiError) {
    expect(first.status).toBe(404); // older kassa: «Nazorat» has no report tab
    return;
  }
  const { report } = first;
  expect(report.day).toBe(localDay());
  expect(report.suspicious.count).toBe(
    report.suspicious.void_items + report.suspicious.station_sale_voids + report.suspicious.camera_alarms + report.suspicious.discounted_orders,
  );
  const waiter = await signIn(waiterPin, 'phone');
  await expect(waiter.api.dailyReport(localDay())).rejects.toMatchObject({ status: 403 }); // money is not for waiters

  const admin = await signIn(adminPin, 'phone');
  const before = report.thresholds;
  if (bossPin !== adminPin) {
    await expect(boss.api.reportSettings({ delivery_late_min: 9 })).rejects.toMatchObject({ status: 403 });
  }
  await expect(admin.api.reportSettings({ call_late_min: 121 })).rejects.toMatchObject({ status: 400 });
  // An omitted limit keeps its value; the report then measures with the new one.
  expect(await admin.api.reportSettings({ delivery_late_min: 7 })).toEqual({ thresholds: { ...before, delivery_late_min: 7 } });
  expect((await boss.api.dailyReport(localDay())).report.thresholds.delivery_late_min).toBe(7);
  await admin.api.reportSettings(before); // leave a real kassa as it was
});

it('«Olib bordim» straight from the kitchen queue: kassa 0.1.13 takes it (TVs only show), an older one refuses', async () => {
  const waiter = await signIn(waiterPin, 'phone');
  const cook = await signIn(cookPin, 'tablet');
  const { version } = await waiter.api.health();
  const free = (await waiter.api.tables()).zones.flatMap((z) => z.tables).find((t: Table) => t.open_order === null);
  const order = await waiter.api.openOrder(free!.id, 2);
  const dishes = (await waiter.api.menu()).categories.flatMap((c) => c.items).filter((i) => i.active && i.stopped !== true).slice(0, 2);
  const sent = await waiter.api.addItems(order.id, { client_ref: `serve-${Date.now()}`, items: dishes.map((d) => ({ portion_id: d.portions[0]!.id, qty: 1, comment: '' })) });
  const [fresh, cooking] = sent.items;
  await cook.api.setItemStatus(cooking!.id, { status: 'started' });
  if (!kassaAtLeast(version, SERVE_ANY_SINCE)) {
    // The phone keeps «Olib bordim» on ready dishes only: this is why.
    await expect(waiter.api.setItemStatus(fresh!.id, { status: 'served' })).rejects.toMatchObject({ status: 409, code: 'bad_transition' });
    return;
  }
  // The cook's board as it was fetched before the waiter served (it refetches every 15 s).
  const board = (await cook.api.queue('all')).items.filter((i) => i.id === fresh!.id || i.id === cooking!.id);
  expect(board).toHaveLength(2);
  const served = await waiter.api.setItemStatus(fresh!.id, { status: 'served' });
  expect(served.items.find((i) => i.id === fresh!.id)?.status).toBe('served');
  expect((await waiter.api.setItemStatus(cooking!.id, { status: 'served' })).items.find((i) => i.id === cooking!.id)?.status).toBe('served');
  // The cook presses «Tayyor» on that stale board after the waiter served: quietly done, nothing breaks.
  await Promise.all(board.map((item) => expect(markReady(cook.api, item)).resolves.toBeUndefined()));
  // Off the kitchen board, and a cook still cannot serve.
  const queue = (await cook.api.queue('all')).items.map((i) => i.id);
  expect(queue).not.toContain(fresh!.id);
  expect(queue).not.toContain(cooking!.id);
  // A served dish is on the bill for good: a second tap or a void is refused.
  await expect(waiter.api.setItemStatus(fresh!.id, { status: 'served' })).rejects.toMatchObject({ status: 409 });
  await expect(waiter.api.setItemStatus(fresh!.id, { status: 'void', reason: 'xato' })).rejects.toBeInstanceOf(ApiError);
});

it('a manager or the director voids a dish the cook already started (reason kept); its waiter may not (PM 2026-12-11)', async () => {
  const waiter = await signIn(waiterPin, 'phone');
  const boss = await signIn(bossPin, 'phone');
  const cook = await signIn(cookPin, 'tablet');
  const free = (await waiter.api.tables()).zones.flatMap((z) => z.tables).find((t: Table) => t.open_order === null);
  const order = await waiter.api.openOrder(free!.id, 2);
  const dish = (await waiter.api.menu()).categories.flatMap((c) => c.items).find((i) => i.active && i.stopped !== true)!;
  const sent = await waiter.api.addItems(order.id, { client_ref: `void-${Date.now()}`, items: [{ portion_id: dish.portions[0]!.id, qty: 1, comment: '' }] });
  const item = sent.items[0]!;
  await cook.api.setItemStatus(item.id, { status: 'started' });
  // The phone offers the waiter no «Bekor qilish» on it: this is why.
  await expect(waiter.api.setItemStatus(item.id, { status: 'void', reason: 'mehmon voz kechdi' })).rejects.toMatchObject({ status: 403 });
  await expect(boss.api.setItemStatus(item.id, { status: 'void', reason: ' ' })).rejects.toBeInstanceOf(ApiError);
  const voided = await boss.api.setItemStatus(item.id, { status: 'void', reason: 'mehmon voz kechdi' });
  expect(voided.items.find((i) => i.id === item.id)).toMatchObject({ status: 'void', void_reason: 'mehmon voz kechdi' });
});
it('«Spisat»: the day per dish, a write-off with its day, a retry writes nothing twice, a cancel gives it back (kassa 0.1.13)', async () => {
  const boss = await signIn(bossPin, 'phone');
  const { version } = await boss.api.health();
  const listed = await boss.api.spisatList().catch((error: unknown) => error);
  if (!kassaAtLeast(version, '0.1.13')) {
    // An older kassa must say 404 on the spisat list (0.1.12 has station days, with its carry): the app hides «Spisat».
    expect(listed).toMatchObject({ status: 404 });
    return;
  }
  expect(listed).not.toBeInstanceOf(ApiError);
  const admin = await signIn(adminPin, 'phone');
  const waiter = await signIn(waiterPin, 'phone');
  const cook = await signIn(stationCookPin, 'phone');
  // A dish of the cook's own station when the cook has one (their rights are checked on it below).
  const dish = (await admin.api.menu()).categories
    .flatMap((c) => c.items)
    .find((i) => i.active && ZAGOTOVKA_STATIONS.includes(i.station) && (!cook.staff.station || i.station === cook.staff.station))!;
  await admin.api.saveBatch({ client_ref: `sp-batch-${Date.now()}`, menu_item_id: dish.id, pieces: 10, lines: [{ name: 'Jest un', unit: 'qop', qty_milli: 1_000 }] });
  const dayRow = async () => {
    const days = await boss.api.stationDays(dish.station);
    return { today: days.to, row: days.days.find((d) => d.day === days.to)!.items.find((i) => i.menu_item_id === dish.id)! };
  };
  const { today, row } = await dayRow();
  expect(row.qoldi).toBe(row.jami - row.sotildi - row.spisat);
  const stockBefore = (await boss.api.stock(dish.station)).items.find((i) => i.menu_item_id === dish.id)!.remaining!;

  // 3 written off on the day shown; the same client_ref again is the same write-off (double tap / lost answer).
  const body = toSpisatRequest(row, today, { all: false, qty: '3' }, 'Kuyib ketdi', `sp-${Date.now()}`)!;
  const first = await boss.api.spisat(body);
  expect(first.writeoff).toMatchObject({ qty: 3, day: today, reason: 'Kuyib ketdi', voided_at: null });
  expect(first.item.qoldi).toBe(row.qoldi - 3);
  expect((await boss.api.spisat(body)).writeoff.id).toBe(first.writeoff.id);
  expect((await dayRow()).row.qoldi).toBe(row.qoldi - 3);
  // The station's «bor son» follows: what is written off is not on sale any more.
  expect((await boss.api.stock(dish.station)).items.find((i) => i.menu_item_id === dish.id)!.remaining).toBe(stockBefore - 3);
  // Kassa 0.1.13: a salat or bar dish has no zagotovka (the app hides it for those stations; the kassa refuses too).
  const salad = (await admin.api.menu()).categories.flatMap((c) => c.items).find((i) => i.active && !ZAGOTOVKA_STATIONS.includes(i.station));
  if (salad) {
    await expect(
      admin.api.saveBatch({ client_ref: `sp-salad-${Date.now()}`, menu_item_id: salad.id, pieces: 5, lines: [{ name: 'Jest un', unit: 'qop', qty_milli: 1_000 }] }),
    ).rejects.toMatchObject({ status: 409, code: 'no_zagotovka' });
  }
  // More than is left is refused with the kassa's message, and nothing is written.
  await expect(boss.api.spisat({ ...body, client_ref: `${body.client_ref}-x`, qty: row.qoldi })).rejects.toMatchObject({ status: 409, code: 'too_many' });
  // Older than yesterday: nobody, not even the director.
  await expect(boss.api.spisat({ ...body, client_ref: `${body.client_ref}-o`, day: previousDay(previousDay(today)) })).rejects.toMatchObject({ status: 409, code: 'too_old' });
  // A waiter has no «Spisat»; the day's list has it.
  await expect(waiter.api.spisatList(today)).rejects.toMatchObject({ status: 403 });
  expect((await boss.api.spisatList(today, dish.station)).items.map((w) => w.id)).toContain(first.writeoff.id);

  // A cook: own station and today only (the kassa answers 403 to a cook without a station: set it in Xodimlar).
  if (cook.staff.station) {
    await expect(cook.api.spisat({ ...body, client_ref: `${body.client_ref}-c`, day: previousDay(today) })).rejects.toMatchObject({ status: 409, code: 'too_old' });
    await expect(cook.api.voidSpisat(first.writeoff.id, 'xato')).rejects.toMatchObject({ status: 403 });
  } else {
    await expect(cook.api.spisatList(today)).rejects.toMatchObject({ status: 403 });
  }

  // Only a manager / the director cancels, with a reason; the pieces are back in the day.
  await expect(boss.api.voidSpisat(first.writeoff.id, ' ')).rejects.toMatchObject({ status: 400, code: 'reason_required' });
  expect((await boss.api.voidSpisat(first.writeoff.id, 'Xato bosildi')).writeoff).toMatchObject({ void_reason: 'Xato bosildi' });
  expect((await dayRow()).row.qoldi).toBe(row.qoldi);
  // The director's report lists it (cancelled), and today's «hisobsiz» is live, not final.
  const report = (await boss.api.dailyReport(today)).report;
  expect(report.spisat?.items.find((w) => w.id === first.writeoff.id)?.voided_at).not.toBeNull();
  expect(report.unaccounted?.final).toBe(false);
});

it('«Ombor»: a count becomes the qoldiq, a zagotovka line takes from it, below zero the kassa says so (kassa 0.1.13)', async () => {
  const boss = await signIn(bossPin, 'phone');
  const { version } = await boss.api.health();
  const listed = await boss.api.ombor().catch((error: unknown) => error);
  if (!kassaAtLeast(version, '0.1.13')) {
    expect(listed).toMatchObject({ status: 404 });
    return;
  }
  expect(listed).not.toBeInstanceOf(ApiError);
  const cook = await signIn(cookPin, 'phone');
  await expect(cook.api.ombor()).rejects.toMatchObject({ status: 403 }); // the manager's and the director's
  const name = `Jest ombor ${Date.now()}`;
  const dish = (await boss.api.menu()).categories.flatMap((c) => c.items).find((i) => i.active && ZAGOTOVKA_STATIONS.includes(i.station))!;
  const batch = (qty: number) =>
    boss.api.saveBatch({ client_ref: `om-${Date.now()}-${qty}`, menu_item_id: dish.id, pieces: 1, lines: [{ name, unit: 'kg', qty_milli: qty }] });
  await batch(500); // the product appears (a cook may type a new one in a zagotovka line) and 0,5 kg went
  const product = (await boss.api.ombor()).items.find((i) => i.name === name)!;
  expect(product).toMatchObject({ used_milli: 500, qoldiq_milli: -500 });
  expect(product.short).toContain('zakupka yozilmagan');
  // «Hozir 5 kg bor»: that is the qoldiq from now on; the next zagotovka takes from it.
  const counted = (await boss.api.omborCount(product.id, toCountRequest('5', 'Jest')!)).item;
  expect(counted).toMatchObject({ qoldiq_milli: 5_000, short: null, last_count: { qty_milli: 5_000 } });
  await batch(2_000);
  expect((await boss.api.ombor()).items.find((i) => i.id === product.id)?.qoldiq_milli).toBe(3_000);
  // «0» is a real count: the shelf is empty.
  expect((await boss.api.omborCount(product.id, toCountRequest('0', '')!)).item.qoldiq_milli).toBe(0);
});

it('«Zakupka»: the manager records today\'s purchases, the cooks get the product, a wrong one is cancelled (kassa 0.1.11)', async () => {
  const boss = await signIn(bossPin, 'phone');
  const { version } = await boss.api.health();
  const listed = await boss.api.purchases().catch((error: unknown) => error);
  if (!kassaAtLeast(version, '0.1.11')) {
    // An older kassa must say 404, so the hub tile says «kassani yangilang (0.1.11)» instead of an error.
    expect(listed).toMatchObject({ status: 404 });
    return;
  }
  expect(listed).not.toBeInstanceOf(ApiError); // 0.1.11+: the real screen, not the upgrade note
  const cook = await signIn(stationCookPin, 'phone');
  await expect(cook.api.purchases()).rejects.toMatchObject({ status: 403 }); // buying is the manager's job

  // «Yangi mahsulot» as the phone sends it: name + unit, the money paid for the whole line; a retry adds nothing.
  const ref = `jest-pu-${Date.now()}`;
  const fresh = { ...startNew(emptyPurchase()), newName: 'Jest pomidor', newUnit: 'kg', qty: '3', priceMode: 'total' as const, price: '100000' };
  const newBody = toPurchaseRequest(fresh, ref, (await boss.api.products()).items)!;
  const first = (await boss.api.addPurchase(newBody)).purchase;
  expect(first).toMatchObject({ name: 'Jest pomidor', unit: 'kg', qty_milli: 3_000, unit_price: 33_333, total: 100_000, voided: false });
  expect((await boss.api.addPurchase(newBody)).purchase.id).toBe(first.id);
  // The cook's Zagotovka list now has it (no money keys for a cook).
  const cookList = (await cook.api.products()).items;
  expect(cookList.find((p) => p.id === first.stock_item_id)).toMatchObject({ name: 'Jest pomidor', unit: 'kg' });
  expect(cookList.some((p) => 'last_price' in p)).toBe(false);

  // A listed product goes by id, priced per unit; the phone's preview rounding is the kassa's.
  const product = (await boss.api.products()).items.find((p) => p.id === first.stock_item_id)!;
  const byId = toPurchaseRequest({ ...pickListed(emptyPurchase(), product), qty: '10,5', price: '95000', supplier: 'Jest', note: 'Chorsu' }, `${ref}-b`, [product])!;
  const second = (await boss.api.addPurchase(byId)).purchase;
  expect(second).toMatchObject({ stock_item_id: product.id, total: 997_500, note: 'Sotuvchi: Jest · Chorsu' });
  // A known product keeps its unit.
  await expect(boss.api.addPurchase({ client_ref: `${ref}-u`, name: 'Jest pomidor', unit: 'dona', qty_milli: 1_000, unit_price: 1 })).rejects.toMatchObject({ status: 400 });

  // Today's list has both; cancelling needs a reason and takes the line out of the day total (a retry is harmless).
  const before = await boss.api.purchases();
  expect(before.purchases.map((p) => p.id)).toEqual(expect.arrayContaining([first.id, second.id]));
  await expect(boss.api.voidPurchase(second.id, ' ')).rejects.toMatchObject({ status: 400, code: 'reason_required' });
  expect((await boss.api.voidPurchase(second.id, 'jest: narx xato')).purchase.voided).toBe(true);
  expect((await boss.api.voidPurchase(second.id, 'jest: narx xato')).purchase.voided).toBe(true);
  const after = await boss.api.purchases();
  expect(after.total).toBe(before.total - 997_500);
  expect(after.purchases.find((p) => p.id === second.id)?.voided).toBe(true);
});

it('«Bron»: booked ahead with dishes, a bill on its table tells the booker, «Keldi» seats them elsewhere and sends the dishes then (kassa 0.1.14)', async () => {
  const waiter = await signIn(waiterPin, 'phone');
  const boss = await signIn(bossPin, 'phone');
  const cook = await signIn(cookPin, 'tablet');
  const { version } = await waiter.api.health();
  if (!kassaAtLeast(version, '0.1.14')) {
    // Older kassa: no «Bron» anywhere (the app hides it on this 404), tables carry no reservation.
    await expect(waiter.api.reservations()).rejects.toMatchObject({ status: 404 });
    await expect(waiter.api.reservationSettings()).rejects.toMatchObject({ status: 404 });
    return;
  }
  // Clock-independent: with a 24 h window every bron of today warns, with 0 one later today does not.
  const { warn_min: original } = await boss.api.reservationSettings();
  await expect(waiter.api.setReservationSettings(1440)).rejects.toMatchObject({ status: 403 });
  await expect(boss.api.setReservationSettings(1441)).rejects.toMatchObject({ status: 400 });
  await boss.api.setReservationSettings(1440);
  try {
    const plain = (await waiter.api.tables()).zones.flatMap((z) => z.tables).filter((t) => t.open_order === null && !t.reservation);
    expect(plain.length).toBeGreaterThanOrEqual(3);
    const [booked, elsewhere, third] = plain as [Table, Table, Table];
    const dishes = (await boss.api.menu()).categories.flatMap((c) => c.items).filter((i) => i.active && i.stopped !== true && i.portions.length > 0);
    const [first, second] = dishes as [(typeof dishes)[number], (typeof dishes)[number]];
    const today = (await waiter.api.reservations()).day;
    const body = {
      client_ref: `bron-${Date.now()}`, table_id: booked.id, day: today, time: '23:59', guests: 6, note: 'jest',
      items: [{ portion_id: first.portions[0]!.id, qty: 2, comment: '' }, { portion_id: second.portions[0]!.id, qty: 1, comment: 'achchiq emas' }],
    };
    await expect(cook.api.reserve(body)).rejects.toMatchObject({ status: 403 });
    const { reservation } = await waiter.api.reserve(body);
    expect(reservation).toMatchObject({ status: 'booked', guests: 6, created_by: waiter.staff.id, warn: true });
    expect(reservation.items).toHaveLength(2);
    // A retry after a lost answer is the same bron.
    expect((await waiter.api.reserve(body)).reservation.id).toBe(reservation.id);
    const shown = (await waiter.api.tables()).zones.flatMap((z) => z.tables).find((t) => t.id === booked.id);
    expect(shown?.reservation).toMatchObject({ id: reservation.id, time: '23:59', guests: 6, warn: true });

    // Walk-ins seated anyway («Ha», by someone else): never refused, and the booker is told.
    const start = (await waiter.api.changes(0)).seq;
    const walkIn = await boss.api.openOrder(booked.id, 2);
    const told = seatedForMe((await waiter.api.changes(start)).events, waiter.staff.id, new Set());
    expect(told).toEqual([expect.objectContaining({ order_id: walkIn.id, by_id: boss.staff.id, notify: waiter.staff.id })]);

    // «Keldi» on its own table: the walk-ins have it → offer another table.
    await expect(waiter.api.arrived(reservation.id)).rejects.toMatchObject({ status: 409, code: 'table_busy' });
    // A held dish now on the stop-list: nothing opens until it is removed.
    await boss.api.setStopped(first.id, true);
    try {
      await expect(waiter.api.arrived(reservation.id, elsewhere.id)).rejects.toMatchObject({ status: 409, code: 'bron_unavailable' });
      // Booking does not check the stop-list (the bron is for later): today's sold-out dish goes on tomorrow's bron.
      const tomorrow = bronDays(today)[1]!;
      const later = await waiter.api.reserve({
        client_ref: `bron4-${Date.now()}`, table_id: third.id, day: tomorrow, time: '19:00', guests: 2,
        items: [{ portion_id: first.portions[0]!.id, qty: 1, comment: '' }],
      });
      expect(later.reservation.items.map((i) => i.menu_item_id)).toEqual([first.id]);
      await waiter.api.cancelReservation(later.reservation.id, 'jest');
    } finally {
      await boss.api.setStopped(first.id, false);
    }
    const held = reservation.items.find((i) => i.menu_item_id === first.id)!;
    expect((await waiter.api.removeReservationItem(reservation.id, held.id)).reservation.items).toHaveLength(1);
    const { order, reservation: seated } = await waiter.api.arrived(reservation.id, elsewhere.id);
    expect(order).toMatchObject({ table_id: elsewhere.id, guests: 6, waiter_id: waiter.staff.id });
    expect(order.items.map((i) => [i.menu_item_id, i.qty, i.status])).toEqual([[second.id, 1, 'new']]);
    expect(seated).toMatchObject({ status: 'arrived', order_id: order.id, table_id: elsewhere.id });
    // Pressed again: the same bill, nothing sent twice; an arrived bron is a bill now, not cancellable.
    const again = await waiter.api.arrived(reservation.id);
    expect(again.order.id).toBe(order.id);
    expect(again.order.items).toHaveLength(1);
    await expect(waiter.api.cancelReservation(reservation.id, 'xato')).rejects.toMatchObject({ status: 409, code: 'reservation_arrived' });

    // Cancel: reason required, a cook may not, the booker may; then «Keldi» is refused.
    const empty = await waiter.api.reserve({ client_ref: `bron2-${Date.now()}`, table_id: third.id, day: today, time: '23:58', guests: 2 });
    await expect(waiter.api.cancelReservation(empty.reservation.id, ' ')).rejects.toMatchObject({ status: 400 });
    await expect(cook.api.cancelReservation(empty.reservation.id, 'kelmaydi')).rejects.toMatchObject({ status: 403 });
    expect((await waiter.api.cancelReservation(empty.reservation.id, 'kelmaydi')).reservation.status).toBe('cancelled');
    await expect(waiter.api.arrived(empty.reservation.id)).rejects.toMatchObject({ status: 409, code: 'reservation_cancelled' });
    const day = await waiter.api.reservations(today);
    expect(day.reservations.filter((r) => [reservation.id, empty.reservation.id].includes(r.id)).map((r) => r.status).sort()).toEqual(['arrived', 'cancelled']);

    // A 0 window: a bron later today is plain free until its time.
    if (new Date().getHours() < 23) {
      await boss.api.setReservationSettings(0);
      const later = await waiter.api.reserve({ client_ref: `bron3-${Date.now()}`, table_id: third.id, day: today, time: '23:59', guests: 3 });
      const free = (await waiter.api.tables()).zones.flatMap((z) => z.tables).find((t) => t.id === third.id);
      expect(free?.reservation).toMatchObject({ id: later.reservation.id, warn: false });
      await waiter.api.cancelReservation(later.reservation.id, 'jest');
    }
  } finally {
    await boss.api.setReservationSettings(original);
  }
});
it('«Bron» changed later: only what changed, more dishes once per cart, nothing after a cancel (kassa 0.1.14)', async () => {
  const waiter = await signIn(waiterPin, 'phone');
  const boss = await signIn(bossPin, 'phone');
  const cook = await signIn(cookPin, 'tablet');
  const { version } = await waiter.api.health();
  if (!kassaAtLeast(version, '0.1.14')) return; // no «Bron» at all (the test above checks the 404)
  const [here, there] = (await waiter.api.tables()).zones.flatMap((z) => z.tables).filter((t) => t.open_order === null) as [Table, Table];
  const dish = (await waiter.api.menu()).categories.flatMap((c) => c.items).find((i) => i.active && i.stopped !== true)!;
  const today = (await waiter.api.reservations()).day;
  const tomorrow = bronDays(today)[1]!;
  const { reservation } = await waiter.api.reserve({ client_ref: `bron5-${Date.now()}`, table_id: here.id, day: tomorrow, time: '19:00', guests: 4, note: 'jest edit' });
  // Another table, time and guests; the day and note sent by nobody stay (the phone sends only what the form changed).
  const moved = (await boss.api.updateReservation(reservation.id, { table_id: there.id, time: '20:30', guests: 6 })).reservation;
  expect(moved).toMatchObject({ id: reservation.id, table_id: there.id, table_name: there.name, day: tomorrow, time: '20:30', guests: 6, note: 'jest edit', status: 'booked' });
  expect((await waiter.api.reservations(tomorrow)).reservations.find((r) => r.id === reservation.id)).toMatchObject({ table_id: there.id, time: '20:30' });
  expect((await waiter.api.updateReservation(reservation.id, { note: '' })).reservation.note).toBe('');
  await expect(waiter.api.updateReservation(reservation.id, { day: previousDay(today) })).rejects.toMatchObject({ status: 400 });
  await expect(cook.api.updateReservation(reservation.id, { guests: 3 })).rejects.toMatchObject({ status: 403 });
  // More dishes: an empty cart is refused, the same cart twice (a retry after a lost answer) adds them once.
  const add = { client_ref: `bron5-add-${Date.now()}`, items: [{ portion_id: dish.portions[0]!.id, qty: 2, comment: '' }] };
  await expect(waiter.api.addReservationItems(reservation.id, { client_ref: `${add.client_ref}-e`, items: [] })).rejects.toMatchObject({ status: 400 });
  expect((await waiter.api.addReservationItems(reservation.id, add)).reservation.items.map((i) => [i.menu_item_id, i.qty])).toEqual([[dish.id, 2]]);
  expect((await waiter.api.addReservationItems(reservation.id, add)).reservation.items).toHaveLength(1);
  // Cancelled: nothing changes any more.
  await waiter.api.cancelReservation(reservation.id, 'jest');
  await expect(waiter.api.updateReservation(reservation.id, { guests: 3 })).rejects.toMatchObject({ status: 409, code: 'reservation_cancelled' });
  await expect(waiter.api.addReservationItems(reservation.id, { ...add, client_ref: `${add.client_ref}-2` })).rejects.toMatchObject({ status: 409, code: 'reservation_cancelled' });
});

it('kassa 0.1.15: one pairing code pairs one phone, and a staff token works only on the phone it was opened on', async () => {
  const bare = createApi(transport, {});
  const { version } = await bare.health();
  const first = await withCode(async (c) => ({ code: c, paired: await bare.pair(c, 'jest one', 'phone') }));
  const second = await withCode(async (c) => ({ code: c, paired: await bare.pair(c, 'jest two', 'phone') }));
  const session = await createApi(transport, { device: first.paired.device_token }).pin(waiterPin);
  // Its own phone keeps working with it.
  expect((await createApi(transport, { device: first.paired.device_token, token: session.token }).tables()).zones.length).toBeGreaterThan(0);
  if (url && !kassaAtLeast(version, '0.1.15')) return; // older kassa: a code lasts 10 minutes and pairs any number of phones

  // The token copied to another phone is refused, so the app falls back to «PIN again» there (its usual 401).
  await expect(createApi(transport, { device: second.paired.device_token, token: session.token }).tables()).rejects.toMatchObject({ status: 401 });
  if (!url) return; // the demo keeps one fixed code (the app re-pairs with it on every start)
  await expect(createApi(transport, { device: second.paired.device_token, token: session.token }).tables()).rejects.toMatchObject({ code: 'token_invalid' });
  // The code that paired the last phone is used up: the server says why (the connect screen shows this message).
  const again = await bare.pair(second.code, 'jest again', 'phone').catch((error: unknown) => error);
  expect(again).toMatchObject({ status: 409, code: 'code_used' });
  expect((again as ApiError).message).toMatch(/kod/i);
});

/**
 * A free table, an order of `qty` of a dish, and that dish marked ready by the cook. On kassa 0.1.15+ the boss first
 * sets the dish's «bor son» (so its otkaz shows in station stock); older kassas may have no station stock at all.
 */
async function cookedDish(qty: number) {
  const waiter = await signIn(waiterPin, 'phone');
  const cook = await signIn(cookPin, 'tablet');
  const boss = await signIn(bossPin, 'phone');
  const { version } = await boss.api.health();
  const menu = await waiter.api.menu();
  const dish = menu.categories.flatMap((c) => c.items).find((i) => i.active && !i.stopped && i.portions.length > 0)!;
  if (kassaAtLeast(version, OTKAZ_SINCE)) await boss.api.setStock({ menu_item_id: dish.id, qty: 50, mode: 'set' });
  const free = (await waiter.api.tables()).zones.flatMap((z) => z.tables).find((t: Table) => t.open_order === null)!;
  const opened = await waiter.api.openOrder(free.id, 2);
  const order = await waiter.api.addItems(opened.id, { client_ref: `otkaz-${Date.now()}-${qty}`, items: [{ portion_id: dish.portions[0]!.id, qty, comment: '' }] });
  const item = order.items.at(-1)!;
  await markReady(cook.api, { ...item, order_id: order.id, table_name: order.table_name, minutes_waiting: 0, late: false } as Parameters<typeof markReady>[1]);
  return { waiter, cook, boss, dish, order, item, version };
}

it('kassa 0.1.15 «otkaz»: a manager or the director cancels a dish already cooked, with a reason; it stays used up', async () => {
  const { waiter, boss, dish, order, item, version } = await cookedDish(2);
  if (!kassaAtLeast(version, OTKAZ_SINCE)) {
    // Up to 0.1.14 nobody may cancel a cooked dish: the phone must not offer it there.
    await expect(boss.api.setItemStatus(item.id, { status: 'void', reason: 'jest' })).rejects.toMatchObject({ status: 409, code: 'bad_transition' });
    return;
  }
  const voider = await signIn(voidPin, 'phone');
  if (voider.staff.role === 'cashier') {
    await expect(voider.api.setItemStatus(item.id, { status: 'void', reason: 'jest' })).rejects.toMatchObject({ status: 403 });
  }
  await expect(waiter.api.setItemStatus(item.id, { status: 'void', reason: 'jest' })).rejects.toMatchObject({ status: 403 });
  await expect(boss.api.setItemStatus(item.id, { status: 'void', reason: ' ' })).rejects.toMatchObject({ status: 400, code: 'reason_required' });

  const before = (await boss.api.stock('all')).items.find((i) => i.menu_item_id === dish.id)!;
  const voided = await boss.api.setItemStatus(item.id, { status: 'void', reason: 'Mijoz voz kechdi' });
  // The bill loses the dish; the pieces do not come back (cooked, then refused): «otkaz» grows, «qoldi» stays.
  expect(voided.subtotal).toBe(order.subtotal - item.price * item.qty);
  expect(voided.items.find((i) => i.id === item.id)).toMatchObject({ status: 'void', void_reason: 'Mijoz voz kechdi' });
  const after = (await boss.api.stock('all')).items.find((i) => i.menu_item_id === dish.id)!;
  expect(after.otkaz).toBe((before.otkaz ?? 0) + item.qty);
  expect(after.remaining).toBe(before.remaining);
  expect(after.to_tables).toBe(before.to_tables - item.qty);

  // A served dish too (late, then refused).
  const second = await waiter.api.addItems(order.id, { client_ref: `otkaz-served-${Date.now()}`, items: [{ portion_id: dish.portions[0]!.id, qty: 1, comment: '' }] });
  const late = second.items.at(-1)!;
  await waiter.api.setItemStatus(late.id, { status: 'served' });
  await expect(boss.api.setItemStatus(late.id, { status: 'void', reason: 'Sovib qolgan' })).resolves.toMatchObject({ status: 'open' });

  // The daily report's loss line and «Otkaz» (who, why, from which status).
  expect((await boss.api.dailyReport(localDay())).report.otkaz?.qty).toBeGreaterThanOrEqual(3);
  const rows = (await boss.api.otkaz(localDay(), null)).items.filter((r) => r.action === 'item.void' && (r.entity_id === item.id || r.entity_id === late.id));
  expect(rows.map((r) => [r.reason, (r.details as { from?: string } | null)?.from]).sort()).toEqual([['Mijoz voz kechdi', 'ready'], ['Sovib qolgan', 'served']]);
});

it('kassa 0.1.15 manager phone: «Tushum» bills, «Otkaz» and devices with «Uzish» — manager / director only', async () => {
  const boss = await signIn(bossPin, 'phone');
  const waiter = await signIn(waiterPin, 'phone');
  const today = localDay();
  const { version } = await boss.api.health();
  if (!kassaAtLeast(version, '0.1.15')) {
    await expect(boss.api.devices(null)).rejects.toMatchObject({ status: 404 }); // older kassa: the phone hides all of it
    return;
  }
  for (const ask of [() => waiter.api.bills(today, null), () => waiter.api.otkaz(today, null), () => waiter.api.devices(null)]) {
    await expect(ask()).rejects.toMatchObject({ status: 403 });
  }
  await expect(boss.api.bills('11.12.2026', null)).rejects.toMatchObject({ status: 400 });

  // First page carries the day's takings; the bills add up to them minus the counter sales (not bills).
  const first = await boss.api.bills(today, null);
  expect(first.summary).not.toBeNull();
  const summary = first.summary!;
  if (first.next_cursor === null) {
    expect(first.bills.reduce((n, b) => n + b.total, 0)).toBe(summary.total - (summary.counter_total ?? 0));
  } else {
    expect((await boss.api.bills(today, first.next_cursor)).summary).toBeNull(); // only the first page
  }
  expect(Array.isArray((await boss.api.otkaz(today, null)).items)).toBe(true);

  // Devices: the asking phone is marked; one per page walks on with the cursor.
  const one = await boss.api.devices(null, 1);
  expect(one.devices).toHaveLength(1);
  expect(one.next_cursor).not.toBeNull();
  const next = await boss.api.devices(one.next_cursor, 1);
  expect(next.devices[0]!.id).not.toBe(one.devices[0]!.id);
  const all = await boss.api.devices(null);
  expect(all.devices.filter((d) => d.this_device)).toHaveLength(1);

  // «Uzish» a lost phone: its token stops at once (it needs a new code); twice is fine; never the phone in hand.
  const lost = await signIn(waiterPin, 'phone');
  const lostRow = (await boss.api.devices(null)).devices.find((d) => !d.this_device && d.last_login?.active && d.name === 'jest phone')!;
  expect(lostRow).toBeDefined();
  const victims = (await boss.api.devices(null)).devices.filter((d) => !d.this_device && d.name === 'jest phone' && d.revoked_at === null);
  for (const d of victims) await boss.api.revokeDevice(d.id);
  await expect(lost.api.tables()).rejects.toMatchObject({ status: 401, code: 'device_unknown' });
  await expect(boss.api.revokeDevice(lostRow.id)).resolves.toMatchObject({ device: { id: lostRow.id } });
  const mine = all.devices.find((d) => d.this_device)!;
  await expect(boss.api.revokeDevice(mine.id)).rejects.toMatchObject({ status: 409, code: 'own_device' });
  await expect(boss.api.revokeDevice('no-such-device')).rejects.toMatchObject({ status: 404 });
});

/** A dish photo fetched the way the app's <Image> does: raw bytes over HTTP, with the given headers only (or removed). */
const fetchPhoto = (path: string, headers: Record<string, string>, method: 'GET' | 'DELETE' = 'GET') =>
  new Promise<{ status: number; type: string; bytes: number }>((resolve, reject) => {
    const r = request(`${url}${path}`, { method, headers }, (res) => {
      let bytes = 0;
      res.on('data', (c: Buffer) => (bytes += c.length));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, type: String(res.headers['content-type'] ?? ''), bytes }));
    });
    r.on('error', reject);
    r.end();
  });

/** A dish photo as the kassa's Admin / a manager's phone sends it: one multipart file field, the staff headers. */
const uploadPhoto = (path: string, headers: Record<string, string>, bytes: Buffer) =>
  new Promise<{ status: number; body: unknown }>((resolve, reject) => {
    const boundary = `jest${Date.now()}`;
    const head = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="dish.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`;
    const payload = Buffer.concat([Buffer.from(head), bytes, Buffer.from(`\r\n--${boundary}--\r\n`)]);
    const r = request(`${url}${path}`, { method: 'POST', headers: { ...headers, 'Content-Type': `multipart/form-data; boundary=${boundary}`, 'Content-Length': payload.length } }, (res) => {
      let text = '';
      res.on('data', (c: Buffer) => (text += c.toString()));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: text ? (JSON.parse(text) as unknown) : null }));
    });
    r.on('error', reject);
    r.end(payload);
  });

it('kassa 0.1.17 menu device: a code and no PIN, it reads the menu and the photos and nothing else; «Uzish» ends it', async () => {
  const admin = await signIn(adminPin, 'phone');
  const { version } = await admin.api.health();
  const bare = createApi(transport, {});
  const before = latestCode();
  const paired = await withCode((c) => bare.pair(c, 'jest menu', 'menu')).catch((error: unknown) => error);
  if (paired instanceof ApiError) {
    // An older kassa refuses the kind before it uses the code: the phone says «update the kassa», and the same code
    // still pairs the device as staff.
    expect(paired).toMatchObject({ status: 400, code: 'bad_request' });
    expect(kassaAtLeast(version, MENU_DEVICE_SINCE)).toBe(false);
    expect(latestCode()).toBe(before);
    await expect(withCode((c) => bare.pair(c, 'jest after menu', 'phone'))).resolves.toHaveProperty('device_token');
    return;
  }
  const { device_token } = paired as { device_token: string };
  const board = createApi(transport, { device: device_token });

  // The menu with its X-Device alone (the same GET the waiter's screen uses)…
  const menu = await board.menu();
  expect(menu.categories.length).toBeGreaterThan(0);
  // …and everything else is refused before routing: health, a PIN (no staff login on it), tables, the feed, staff.
  for (const ask of [() => board.health(), () => board.pin(waiterPin), () => board.tables(), () => board.changes(0), () => board.staff()]) {
    await expect(ask()).rejects.toMatchObject({ status: 403, code: 'device_kind' });
  }

  // Photos: a path on the kassa (never a full URL: the phone would send its token there), read with the X-Device alone.
  const dishes = menu.categories.flatMap((c) => c.items);
  const live = url && !version.includes('demo'); // the mock serves fixed demo photos and takes no upload
  if (live) {
    const dish = dishes[0]!;
    const sent = await uploadPhoto(`/v1/menu/items/${encodeURIComponent(dish.id)}/image`, { 'X-Device': admin.device, Authorization: `Bearer ${admin.token}` }, readFileSync(`${__dirname}/../../assets/demo-menu/mi-osh.jpg`));
    expect(sent).toMatchObject({ status: 200, body: { id: dish.id } });
    await expect(uploadPhoto(`/v1/menu/items/${encodeURIComponent(dish.id)}/image`, { 'X-Device': device_token }, Buffer.from('x'))).resolves.toMatchObject({ status: 403 });
  }
  const images = (await board.menu()).categories.flatMap((c) => c.items).flatMap((i) => (typeof i.image === 'string' ? [i.image] : []));
  for (const path of images) expect(path).toMatch(/^\/v1\/menu\/items\/[^/]+\/image\?v=/);
  if (url) {
    expect(images.length).toBeGreaterThan(0);
    const shown = await fetchPhoto(images[0]!, { 'X-Device': device_token });
    expect(shown).toMatchObject({ status: 200 });
    expect(shown.type).toMatch(/^image\/(jpeg|png|webp)/);
    expect(shown.bytes).toBeGreaterThan(0);
  }
  if (live) {
    // A staff phone (OTA 8: photos in the waiter's menu, bill, stop-list) reads it with its X-Device and staff token.
    const staffRead = await fetchPhoto(images[0]!, { 'X-Device': admin.device, Authorization: `Bearer ${admin.token}` });
    expect(staffRead).toMatchObject({ status: 200 });
    expect(staffRead.type).toMatch(/^image\/(jpeg|png|webp)/);
    const dish = dishes[0]!;
    const removed = await fetchPhoto(`/v1/menu/items/${encodeURIComponent(dish.id)}/image`, { 'X-Device': admin.device, Authorization: `Bearer ${admin.token}` }, 'DELETE');
    expect(removed.status).toBe(200);
  }

  // Qurilmalar lists it as a menu device; «Uzish» there ends it: its next call is 401 device_unknown (→ code screen).
  const row = (await admin.api.devices(null)).devices.find((d) => d.kind === 'menu' && d.name === 'jest menu' && d.revoked_at === null);
  expect(row).toBeDefined();
  await admin.api.revokeDevice(row!.id);
  await expect(board.menu()).rejects.toMatchObject({ status: 401, code: 'device_unknown' });
});

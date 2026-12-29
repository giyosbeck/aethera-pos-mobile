import { addLine, emptyCart, setQty, toRequest, cartCount, cartTotal } from './cart';
import { alarmsIn, callsForManagers, callsToRing, nextCursor, newForStations, newlyReady, seatedForWaiters, staleRoots, unattendedForWaiters, UNATTENDED_FRESH_MS, waiterOwnsCall } from './changes';
import { canControl, counterSales, duration, levelTone, listedAlerts, localDay } from './control';
import { parseConnectLink, parseManualAddress } from './connect-link';
import type { Call, Category, ChangeEvent, DailyReport, HttpRequest, ItemEventData, QueueItem, Staff } from './contract';
import { createApi } from './api';
import { hubTiles, kitchenActions, purchasesTile } from './hub';
import { activeStations, inStations, markReady, toggleStation, toTickets } from './kitchen';
import { ApiError } from './http';
import { filterMenu, hasStopList } from './menu';
import { allowedSegments, routeFor } from './route';
import { canSell, countDiff, parseCount, stationDay } from './sales';
import { defaultPin, manageableRoles, newPersonRoles, offeredRoles, staffBody, type StaffDraft } from './staff';
import { canStop, canVoidItem, EMPTY, isExpired, modeForRole } from './session-store';
import { featuresOff } from './version';
import { ru, uz } from '../i18n/dictionary';
import { groupDigits, personRole, roleLabel, translate, type Key } from '../i18n';

describe('kassa QR link', () => {
  it('reads host, port and the pairing code from the kassa QR', () => {
    expect(parseConnectLink('aethera-pos://connect?host=192.168.1.20&port=7070&code=042913')).toEqual({ host: '192.168.1.20', port: 7070, code: '042913' });
  });
  it('defaults the port and survives whitespace from the scanner', () => {
    expect(parseConnectLink('  aethera-pos://connect?code=123456&host=10.0.0.5 ')).toEqual({ host: '10.0.0.5', port: 7070, code: '123456' });
  });
  it('rejects other QR codes (a menu link, a bad code) instead of pairing with garbage', () => {
    expect(parseConnectLink('https://namuna.uz/menu')).toBeNull();
    expect(parseConnectLink('aethera-pos://connect?host=192.168.1.20&code=12')).toBeNull();
    expect(parseConnectLink('aethera-pos://connect?host=999.1.1.1&code=123456')).toBeNull();
  });
  it('accepts a typed IP with or without port and http prefix', () => {
    expect(parseManualAddress('192.168.1.10')).toEqual({ host: '192.168.1.10', port: 7070 });
    expect(parseManualAddress('http://192.168.1.10:7071/')).toEqual({ host: '192.168.1.10', port: 7071 });
    expect(parseManualAddress('192.168.1')).toBeNull();
    expect(parseManualAddress('192.168.1.10:99999')).toBeNull();
  });
});

describe('cart and client_ref', () => {
  let n = 0;
  const ref = () => `ref-${++n}`;
  const line = { menuItemId: 'm1', portionId: 'p1', nameUz: 'Osh', nameRu: 'Плов', label: '1 porsiya', price: 45000, qty: 1, comment: '' };

  it('keeps the same client_ref while the cart is unchanged, so a double tap or retry is one send', () => {
    const cart = addLine(emptyCart(ref), line, ref);
    expect(toRequest(cart).client_ref).toBe(toRequest(cart).client_ref);
  });
  it('makes a new client_ref after any edit (an edited cart is a different send)', () => {
    const first = addLine(emptyCart(ref), line, ref);
    const second = setQty(first, first.lines[0]!.key, 3, ref);
    expect(second.ref).not.toBe(first.ref);
  });
  it('merges the same portion+comment, keeps a different comment as its own kitchen line', () => {
    const a = addLine(emptyCart(ref), line, ref);
    const b = addLine(a, { ...line, qty: 2 }, ref);
    const c = addLine(b, { ...line, comment: 'achchiq emas' }, ref);
    expect(c.lines.map((l) => l.qty)).toEqual([3, 1]);
    expect(cartCount(c)).toBe(4);
    expect(cartTotal(c)).toBe(180000);
    expect(toRequest(c).items[1]).toEqual({ portion_id: 'p1', qty: 1, comment: 'achchiq emas' });
  });
  it('drops a line when its quantity goes to zero', () => {
    const a = addLine(emptyCart(ref), line, ref);
    expect(setQty(a, a.lines[0]!.key, 0, ref).lines).toHaveLength(0);
  });
});

const item = (over: Partial<ItemEventData> = {}): ItemEventData => ({
  id: 'i1', menu_item_id: 'm1', portion_id: 'p1', name_uz: 'Osh', name_ru: 'Плов', label: '1', qty: 1, price: 1, comment: '',
  station: 'oshxona', status: 'new', sent_at: '2026-12-09T10:00:00Z', started_at: null, ready_at: null, served_at: null,
  void_reason: null, order_id: 'o1', table_name: '3', ...over,
});
const ev = (seq: number, type: 'item.created' | 'item.status', data: ItemEventData): ChangeEvent => ({ seq, type, at: '', data });

describe('live changes', () => {
  it('advances to the last event seq', () => {
    expect(nextCursor(10, { seq: 12, events: [ev(11, 'item.created', item()), ev(12, 'item.status', item())] })).toEqual({ since: 12, reset: false, more: false });
  });
  it('resets when the kassa restarted (its seq went below ours)', () => {
    expect(nextCursor(500, { seq: 3, events: [] })).toEqual({ since: 3, reset: true, more: false });
  });
  it('polls again at once when a full page of 200 came back', () => {
    const events = Array.from({ length: 200 }, (_, i) => ev(i + 1, 'item.created', item()));
    expect(nextCursor(0, { seq: 350, events }).more).toBe(true);
  });
  it('marks the right queries stale', () => {
    expect([...staleRoots([{ seq: 1, type: 'menu.updated', at: '', data: { version: 2 } }])]).toEqual(['menu']);
    expect(staleRoots([ev(1, 'item.status', item())]).has('queue')).toBe(true);
    // Station sales (kassa 0.1.5): a sale or a stock change refreshes only the «Sotuv» screen, never the waiter's
    // tables; a zakupka/partiya refreshes «Zagotovka», «Zakupka» and the product list (a product the manager just
    // bought must reach the cook's picker), never the floor.
    const stock = { day: '2026-12-10', menu_item_id: 'mi-samsa', station: 'tandir', start: 200, remaining: 170 };
    expect([...staleRoots([{ seq: 2, type: 'stock.updated', at: '', data: stock }])]).toEqual(['stock', 'stationDays']);
    expect([...staleRoots([{ seq: 3, type: 'inventory.updated', at: '', data: { purchase_id: 'p1' } }])]).toEqual(['batches', 'purchases', 'products', 'ombor']);
    // Kassa 0.1.13: a «Spisat» (or its cancel) refreshes the day under Zagotovka; a count the ombor list in Zakupka.
    const spisat = { id: 'w1', day: '2026-12-10', menu_item_id: 'mi-samsa', station: 'tandir' };
    expect([...staleRoots([{ seq: 4, type: 'stock.spisat', at: '', data: spisat }])]).toEqual(['stock', 'stationDays', 'spisat']);
    expect([...staleRoots([{ seq: 5, type: 'ombor.updated', at: '', data: { stock_item_id: 'p1' } }])]).toEqual(['ombor']);
  });
  it('never refetches the daily report on a feed event (the kassa asked: open or pull-down only, it is heavy)', () => {
    const types = ['item.created', 'item.status', 'order.paid', 'tables.updated', 'stock.updated', 'station.sale', 'stock.spisat', 'ombor.updated', 'call.created', 'call.done', 'alert.created', 'alert.acked', 'rating.created', 'something.new'];
    const roots = staleRoots(types.map((type, i) => ({ seq: i + 1, type, at: '', data: item() })) as ChangeEvent[]);
    expect(roots.has('report')).toBe(false);
    expect(roots.has('calls')).toBe(true); // the waiting tables on «Nazorat» still follow the feed
  });
  it('announces a ready dish only for my orders and only once', () => {
    const events = [ev(1, 'item.status', item({ status: 'ready' })), ev(2, 'item.status', item({ id: 'i2', status: 'ready', order_id: 'other' }))];
    expect(newlyReady(events, new Set(['o1']), new Set()).map((i) => i.id)).toEqual(['i1']);
    expect(newlyReady(events, new Set(['o1']), new Set(['i1']))).toEqual([]);
    expect(newlyReady([ev(3, 'item.status', item({ status: 'started' }))], new Set(['o1']), new Set())).toEqual([]);
  });
  it('rings the kitchen only for new dishes of the selected station', () => {
    const events = [ev(1, 'item.created', item({ station: 'bar' }))];
    expect(newForStations(events, ['kabob'])).toHaveLength(0);
    expect(newForStations(events, ['bar'])).toHaveLength(1);
    expect(newForStations(events, null)).toHaveLength(1);
    // The oshpaz tablet (everything but salads) still chimes for a bar/kabob dish.
    expect(newForStations(events, ['oshxona', 'kabob', 'tandir', 'bar'])).toHaveLength(1);
  });
});

const q = (over: Partial<QueueItem>): QueueItem => ({ ...item(), waiter_name: 'Aziz', minutes_waiting: 1, late: false, ...over });

describe('kitchen tickets', () => {
  it('groups dishes by order, longest-waiting first; a ready dish has left the board, like on the kitchen TV', () => {
    const tickets = toTickets([
      q({ id: 'a', order_id: 'o1', minutes_waiting: 3 }),
      q({ id: 'b', order_id: 'o2', minutes_waiting: 25, late: true, table_name: '7', status: 'started' }),
      q({ id: 'c', order_id: 'o3', status: 'ready', minutes_waiting: 40 }),
      q({ id: 'd', order_id: 'o1', status: 'ready' }),
    ]);
    expect(tickets.map((t) => t.orderId)).toEqual(['o2', 'o1']);
    expect(tickets[0]!.late).toBe(true);
    expect(tickets[1]!.items.map((i) => i.id)).toEqual(['a']);
  });

  describe('«Tayyor», the only kitchen button (owner 2026-12-10: no «Boshladim»)', () => {
    const conflict = () => new ApiError(409, { error: { code: 'bad_transition', message: 'x' } });
    const recorder = (fail: Partial<Record<string, () => Error>> = {}) => {
      const sent: string[] = [];
      const api = {
        setItemStatus: async (_id: string, body: { status: string }) => {
          sent.push(body.status);
          const error = fail[body.status]?.();
          if (error) throw error;
          return {} as never;
        },
      };
      return { api, sent };
    };

    it('takes a new dish through started to ready: the kassa refuses new → ready in one step', async () => {
      const { api, sent } = recorder();
      await markReady(api, q({ status: 'new' }));
      expect(sent).toEqual(['started', 'ready']);
      const later = recorder();
      await markReady(later.api, q({ status: 'started' }));
      expect(later.sent).toEqual(['ready']);
    });

    it('a dish someone else moved first is not an error: already started goes on to ready, already ready stops', async () => {
      const started = recorder({ started: conflict });
      await markReady(started.api, q({ status: 'new' }));
      expect(started.sent).toEqual(['started', 'ready']);
      await expect(markReady(recorder({ ready: conflict }).api, q({ status: 'started' }))).resolves.toBeUndefined();
    });

    it('any other failure reaches the screen (a cook must see that «Tayyor» did not go through)', async () => {
      const offline = recorder({ started: () => new ApiError(403, { error: { code: 'forbidden', message: 'x' } }) });
      await expect(markReady(offline.api, q({ status: 'new' }))).rejects.toMatchObject({ status: 403 });
      expect(offline.sent).toEqual(['started']);
    });
  });
});

describe('menu search', () => {
  const cats = [
    { id: 'c1', name_uz: 'Ikkinchi', name_ru: 'Вторые', sort: 1, items: [
      { id: 'm1', name_uz: 'Qoʻy goʻshti', name_ru: 'Баранина', station: 'oshxona' as const, target_min: 20, active: true, portions: [{ id: 'p', label: '1', price: 1 }] },
      { id: 'm2', name_uz: 'Osh', name_ru: 'Плов', station: 'oshxona' as const, target_min: 20, active: false, portions: [{ id: 'p2', label: '1', price: 1 }] },
    ] },
  ];
  it("finds a dish typed with ' or without the apostrophe, and in Russian", () => {
    expect(filterMenu(cats, null, "qo'y").map((i) => i.id)).toEqual(['m1']);
    expect(filterMenu(cats, null, 'qoy gosh').map((i) => i.id)).toEqual(['m1']);
    expect(filterMenu(cats, null, 'баран').map((i) => i.id)).toEqual(['m1']);
  });
  it('hides dishes switched off at the kassa', () => {
    expect(filterMenu(cats, 'c1', '').map((i) => i.id)).toEqual(['m1']);
  });
});

describe('session routing', () => {
  const paired = { ...EMPTY, server: { host: '1.2.3.4', port: 7070 }, deviceToken: 'd' };
  it('walks connect → PIN → role screen', () => {
    expect(routeFor(EMPTY)).toBe('connect');
    expect(routeFor(paired)).toBe('login');
    expect(routeFor({ ...paired, staffToken: 't', staff: { id: 's', name: 'A', role: 'cook' }, mode: 'kitchen' })).toBe('kitchen');
    expect(routeFor({ ...paired, staffToken: 't', staff: { id: 's', name: 'A', role: 'admin' }, mode: null })).toBe('mode');
  });
  it('lets demo run without a server address', () => {
    expect(routeFor({ ...EMPTY, demo: true, deviceToken: 'd' })).toBe('login');
  });
  it('maps roles to screens; admin and cashier choose', () => {
    expect(modeForRole('waiter')).toBe('waiter');
    expect(modeForRole('cook')).toBe('kitchen');
    expect(modeForRole('cashier')).toBeNull();
    expect(allowedSegments('waiter')).toContain('settings');
    // The GPL text and where the source is must open for everyone who can open Sozlamalar (it was bounced back once).
    for (const target of ['waiter', 'kitchen', 'mode', 'home'] as const) expect(allowedSegments(target)).toContain('licenses');
    // «Sotuv» opens from the kitchen header; a signed-out phone never reaches it.
    expect(allowedSegments('kitchen')).toContain('sales');
    // The hub's Zakupka tile opens /purchases: the route guard must let the manager's home reach it.
    expect(allowedSegments('mode')).toContain('purchases');
    expect(allowedSegments('login')).toEqual(['login']);
  });
  it('treats an expired staff token as signed out', () => {
    expect(isExpired('2026-01-01T00:00:00Z', Date.parse('2026-12-09T00:00:00Z'))).toBe(true);
    expect(isExpired(null)).toBe(false);
  });
});

describe('i18n', () => {
  it('has every Uzbek key in Russian too', () => {
    expect(Object.keys(ru).sort()).toEqual(Object.keys(uz).sort());
  });
  it('uses the real Uzbek oʻ/gʻ letter, not an ASCII apostrophe', () => {
    expect(Object.values(uz).filter((s) => /[og]'/i.test(s))).toEqual([]);
  });
  it('fills placeholders and groups money like the receipt', () => {
    expect(translate('uz', 'common.sum', { amount: groupDigits(1234500) })).toBe('1\u00A0234\u00A0500 soʻm');
    expect(translate('ru', 'order.title', { table: 'A2' })).toBe('Стол A2');
    // Sinov names tables «Stol 05-1»: that name as it is in every text (PM 2026-12-26), never «Stol 05-1-stol»
    expect(translate('uz', 'call.title', { table: 'Stol 05-1' })).toBe('Stol 05-1 chaqiryapti');
    expect(translate('ru', 'call.title', { table: 'Stol 05-1' })).toBe('Stol 05-1 зовёт');
    expect(translate('uz', 'control.seatedTitle', { table: 'Stol 05-1' })).toBe('Stol 05-1: mehmon oʻtirdi');
    // owner's wording for the waiter (kutilmalar E-6), where the table is only a number
    expect(translate('uz', 'control.seatedTitle', { table: '3' })).toBe('3-stolga mehmon oʻtirdi');
    expect(translate('ru', 'control.seatedTitle', { table: 'Stol 05-1' })).toBe('Stol 05-1: гости сели');
    expect(translate('uz', 'call.title', { table: '3' })).toBe('3-stol chaqiryapti');
    expect(translate('uz', 'call.title', { table: 'Stolovaya' })).toBe('Stolovaya-stol chaqiryapti'); // a word, not «Stol …»
    // both report sections name a table the same way, whatever the kassa calls it
    expect(translate('uz', 'report.slowTable', { table: 'Stol 05-1', n: 2, avg: '9:00', max: '12:00' })).toBe('Stol 05-1 · 2 ta · oʻrtacha 9:00 · eng uzoq 12:00');
    expect(translate('uz', 'report.slowTable', { table: '1', n: 1, avg: '0:02', max: '0:02' })).toBe('1-stol · 1 ta · oʻrtacha 0:02 · eng uzoq 0:02');
    expect(translate('uz', 'report.worst', { table: 'Stol 05-1', item: 'Osh', waiter: '—', time: '12:00 (13:05)' })).toBe('Stol 05-1 · Osh · — · 12:00 (13:05)');
  });
});

describe('kitchen tablet stations', () => {
  it('a cook with a station is locked to it on any phone; without one the device choice applies', () => {
    // Shashlikchi signs in on a phone that a salatchi used before: kabob orders, not salads.
    expect(activeStations({ id: 's', name: 'Bobur', role: 'cook', station: 'kabob' }, ['salat'])).toEqual(['kabob']);
    // Kassa 0.1.2 sends no station: the device's choice, or «all» when nothing was picked — nothing is hidden.
    expect(activeStations({ id: 's', name: 'Rustam', role: 'cook' }, ['oshxona'])).toEqual(['oshxona']);
    expect(activeStations({ id: 's', name: 'Rustam', role: 'cook' }, null)).toBeNull();
    const oshpaz = ['oshxona', 'kabob', 'tandir', 'bar'];
    expect(inStations('kabob', oshpaz)).toBe(true);
    expect(inStations('salat', oshpaz)).toBe(false);
    expect(inStations('anything-new', null)).toBe(true);
  });
  it('toggles: all → one station → more; removing the last goes back to all (never an empty screen)', () => {
    expect(toggleStation(null, 'salat')).toEqual(['salat']);
    expect(toggleStation(['salat'], 'oshxona')).toEqual(['salat', 'oshxona']);
    expect(toggleStation(['salat'], 'salat')).toBeNull();
  });
});

describe('roles and stop-list', () => {
  const cat = (items: Partial<import('./contract').MenuItem>[]): Category[] => [{
    id: 'c', name_uz: 'C', name_ru: 'C', sort: 1,
    items: items.map((i, n) => ({ id: `i${n}`, name_uz: `T${n}`, name_ru: '', station: 'oshxona', target_min: 10, active: true, portions: [{ id: `p${n}`, label: '1', price: 1 }], ...i })),
  }];
  it('manager and director pick their screen; only kitchen, manager, director touch the stop-list', () => {
    expect(modeForRole('manager')).toBeNull();
    expect(canStop({ id: 'm', name: 'M', role: 'manager' })).toBe(true);
    expect(canStop({ id: 'w', name: 'W', role: 'waiter' })).toBe(false);
    expect(canStop({ id: 'k', name: 'K', role: 'cashier' })).toBe(false);
  });
  it('a waiter voids only their own dish the cook has not started; only a manager or the director a started one (PM 2026-12-11)', () => {
    const mine = { waiter_id: 'w', status: 'open' } as const;
    const waiter = { id: 'w', name: 'W', role: 'waiter' } as const;
    const other = { id: 'w2', name: 'W2', role: 'waiter' } as const;
    expect(canVoidItem(waiter, mine, { status: 'new' }, true)).toBe(true);
    expect(canVoidItem(waiter, mine, { status: 'started' }, true)).toBe(false);
    expect(canVoidItem(other, mine, { status: 'new' }, true)).toBe(false);
    expect(canVoidItem({ id: 'a', name: 'A', role: 'admin' }, mine, { status: 'started' }, false)).toBe(true);
    expect(canVoidItem({ id: 'c', name: 'C', role: 'cashier' }, mine, { status: 'new' }, true)).toBe(true);
    expect(canVoidItem({ id: 'c', name: 'C', role: 'cashier' }, mine, { status: 'started' }, true)).toBe(false);
    expect(canVoidItem({ id: 'k', name: 'K', role: 'cook' }, mine, { status: 'new' }, true)).toBe(false);
    expect(canVoidItem(null, mine, { status: 'new' }, true)).toBe(false);
  });
  it('a cooked dish the guest refuses («otkaz»): a manager or the director, only on kassa 0.1.15+ and an open bill', () => {
    const open = { waiter_id: 'w', status: 'open' } as const;
    const statuses = ['new', 'started', 'ready', 'served', 'void'] as const;
    const manager = { id: 'm', name: 'M', role: 'manager' } as const;
    const admin = { id: 'a', name: 'A', role: 'admin' } as const;
    // Kassa 0.1.15: ready and served too; an older kassa answers 409 to everyone, so the phone does not offer it.
    expect(statuses.map((status) => canVoidItem(manager, open, { status }, true))).toEqual([true, true, true, true, false]);
    expect(statuses.map((status) => canVoidItem(admin, open, { status }, true))).toEqual([true, true, true, true, false]);
    expect(statuses.map((status) => canVoidItem(manager, open, { status }, false))).toEqual([true, true, false, false, false]);
    // The kassa refuses a cooked void to the cashier and the waiter (403), even their own order.
    expect(canVoidItem({ id: 'c', name: 'C', role: 'cashier' }, open, { status: 'ready' }, true)).toBe(false);
    expect(canVoidItem({ id: 'w', name: 'W', role: 'waiter' }, open, { status: 'served' }, true)).toBe(false);
    // A paid bill is out of scope (409 order_closed): nothing is voidable there, whoever asks.
    expect(statuses.map((status) => canVoidItem(manager, { waiter_id: 'w', status: 'closed' }, { status }, true))).toEqual([false, false, false, false, false]);
  });
  it('waiter menu keeps a stop-listed dish (greyed) but not one the admin switched off', () => {
    const items = filterMenu(cat([{ active: true }, { active: false, stopped: true }, { active: false }]), null, '');
    expect(items.map((i) => i.id)).toEqual(['i0', 'i1']);
  });
  it('knows a kassa without a stop-list by the missing field', () => {
    expect(hasStopList({ version: 1, categories: cat([{}]) })).toBe(false);
    expect(hasStopList({ version: 1, categories: cat([{ stopped: false }]) })).toBe(true);
  });
});

describe('station sales «Sotuv» (kassa 0.1.5)', () => {
  it('opens «Sotuv» for the till, the manager and the director — never a cook (owner: Zagotovka is enough) or a waiter', () => {
    expect(canSell({ id: 'k', name: 'Botir', role: 'cook', station: 'tandir' })).toBe(false);
    expect(canSell({ id: 'm', name: 'Sardor', role: 'manager' })).toBe(true);
    expect(canSell({ id: 'c', name: 'Kassir', role: 'cashier' })).toBe(true);
    expect(canSell({ id: 'w', name: 'Aziz', role: 'waiter' })).toBe(false);
    expect(canSell(null)).toBe(false);
  });

  it('counts the station day in pieces only: sold = kassa checks (tables + S-tables), never station money', () => {
    // One kassa: the hall and the «Olib ketish» S-tables are both paid at the till, so `to_tables` is everything sold.
    // A station that takes no money must not see takeaway cash, nor the station-sale count, on its own screen.
    const kassa = { start: 200, to_tables: 30, takeaway: 0, remaining: 170, takeaway_sum: 0, takeaway_cash: 0, sales: 0, sold_out: 0 };
    expect(stationDay(kassa)).toEqual({ start: 200, sold: 30, otkaz: 0, remaining: 170 });
  });

  it('kassa 0.1.15: a cooked dish cancelled («otkaz») is shown apart, so there − sold − otkaz = left adds up', () => {
    // Without it the manager saw «bor edi 12 · sotildi 2 · qoldi 8» and two pieces missing with no reason.
    const day = stationDay({ start: 12, to_tables: 2, otkaz: 2, remaining: 8 });
    expect(day).toEqual({ start: 12, sold: 2, otkaz: 2, remaining: 8 });
    expect(day.start - day.sold - day.otkaz).toBe(day.remaining);
  });

  it('says the evening difference the way the contract signs it: below zero = pieces missing', () => {
    // diff = counted − remaining: 170 left by the kassa, 167 on the tray → 3 missing («kam»).
    expect(countDiff(-3)).toEqual({ kind: 'less', n: 3 });
    expect(countDiff(2)).toEqual({ kind: 'more', n: 2 });
    expect(countDiff(0)).toEqual({ kind: 'none', n: 0 });
  });

  it('has no station selling or station money left in the texts', () => {
    // Owner 2026-12-10: the shashlikchi / somsachi only cook and hand over; takeaway is a kassa check too.
    for (const dict of [uz, ru]) {
      const keys = Object.keys(dict);
      expect(keys.filter((k) => /^sales\.(sell|paid|cash|takeaway|void|today)/.test(k))).toEqual([]);
      expect(dict['report.stockLine']).not.toMatch(/\{(sum|cash)\}/);
    }
    expect(translate('uz', 'sales.diffLess', { n: 3 })).toBe('Farq: 3 ta kam');
  });

  it('reads counts and money from the number pad, refusing what the kassa would refuse', () => {
    expect(parseCount('200', 0, 100000)).toBe(200);
    expect(parseCount(' 160 000 ', 0, 200000)).toBe(160000);
    expect(parseCount('0', 1, 999)).toBeNull(); // a sale of 0 pieces
    expect(parseCount('1000', 1, 999)).toBeNull();
    expect(parseCount('2.5', 0, 10)).toBeNull(); // pieces are whole
    expect(parseCount('-3', 0, 10)).toBeNull();
    expect(parseCount('', 0, 10)).toBeNull();
  });
});

describe('guest calls and camera alerts', () => {
  const call = (over: Partial<Call>): ChangeEvent => ({
    seq: 1, type: 'call.created', at: '',
    data: {
      id: 'c1', table_id: 't3', table_name: '3', zone_name: 'Zal', kind: 'bill', status: 'open', at: '', last_ring_at: '',
      rings: 1, waiter_id: 'me', waiter_name: 'Aziz', done_at: null, done_by_name: null, ...over,
    },
  });

  it('sends a no-waiter call to the managers where the kassa marks it (Sinov NFC), and only there', () => {
    const toManagers = call({ waiter_id: null, to_managers: true });
    expect(callsToRing([toManagers], 'me', new Set())).toHaveLength(0); // waiters stay quiet: the manager sends someone
    expect(callsForManagers([toManagers], new Set())).toHaveLength(1);
    expect(callsForManagers([call({ waiter_id: null })], new Set())).toHaveLength(0); // Namuna: unmarked → waiters only
    expect(callsForManagers([call({ waiter_id: 'me' })], new Set())).toHaveLength(0); // a waiter has the table
    expect(callsForManagers([toManagers], new Set(['c1:1']))).toHaveLength(0); // rung once per ring
  });

  it('keeps a managers\' call off the waiter\'s Stollar list too: «Bajarildi» on it is the managers\' only', () => {
    expect(waiterOwnsCall({ waiter_id: null, to_managers: true }, 'me')).toBe(false); // e2e 2026-12-20: it showed there
    expect(waiterOwnsCall({ waiter_id: null }, 'me')).toBe(true); // Namuna: unmarked → every waiter answers
    expect(waiterOwnsCall({ waiter_id: 'me' }, 'me')).toBe(true);
    expect(waiterOwnsCall({ waiter_id: 'other' }, 'me')).toBe(false);
    expect(waiterOwnsCall({ waiter_id: null }, undefined)).toBe(true); // signed-out moment: still the shared calls
    expect(waiterOwnsCall({ waiter_id: 'me' }, undefined)).toBe(false);
  });

  it('rings my tables and tables without an order, not a colleague\'s; a repeat press rings again once', () => {
    expect(callsToRing([call({})], 'me', new Set())).toHaveLength(1);
    expect(callsToRing([call({ waiter_id: null })], 'me', new Set())).toHaveLength(1); // no order → every waiter
    expect(callsToRing([call({ waiter_id: 'other' })], 'me', new Set())).toHaveLength(0);
    // The same ring delivered twice (two polls overlapping) is one ring; the guest pressing again (rings 2) is a new one.
    expect(callsToRing([call({})], 'me', new Set(['c1:1']))).toHaveLength(0);
    expect(callsToRing([call({ rings: 2 })], 'me', new Set(['c1:1']))).toHaveLength(1);
    expect(callsToRing([{ ...call({}), type: 'call.done' } as ChangeEvent], 'me', new Set())).toHaveLength(0);
    expect([...staleRoots([call({})])]).toEqual(['calls']);
  });

  it('stays quiet for a call already answered in the same replayed page (phone back from the pocket)', () => {
    const done = { ...call({ status: 'done' }), seq: 2, type: 'call.done' } as ChangeEvent;
    expect(callsToRing([call({}), done], 'me', new Set())).toHaveLength(0);
    // Another table's call in that page still rings.
    expect(callsToRing([call({ id: 'c2' }), call({}), done], 'me', new Set()).map((c) => c.id)).toEqual(['c2']);
  });

  it('gives a heads-up only for warn/alarm camera alerts, to the manager and the director only', () => {
    const alert = (level: 'info' | 'warn' | 'alarm'): ChangeEvent => ({ seq: 1, type: 'alert.created', at: '', data: { id: level, kind: 'k', level } });
    expect(alarmsIn([alert('info'), alert('warn'), alert('alarm')]).map((a) => a.id)).toEqual(['warn', 'alarm']);
    // Already «Koʻrdim» in the same replayed page: no heads-up.
    const acked: ChangeEvent = { seq: 2, type: 'alert.acked', at: '', data: { id: 'alarm', by: 'Sardor' } };
    expect(alarmsIn([alert('warn'), alert('alarm'), acked]).map((a) => a.id)).toEqual(['warn']);
    expect(canControl({ id: 'm', name: 'M', role: 'manager' })).toBe(true);
    expect(canControl({ id: 'c', name: 'C', role: 'cashier' })).toBe(false);
    expect(levelTone('alarm')).toBe('danger');
  });

  it('keeps per-visit «mehmon oʻtirdi» out of the manager\'s alert list, every other kind stays', () => {
    const alert = (id: string, kind: string) =>
      ({ id, at: '', received_at: '', kind, level: 'info', zone: null, table: 'Stol 05-1', camera: null, title: '', text: '', clip_url: null, acked_by: null, acked_at: null }) as const;
    const listed = listedAlerts([alert('a', 'table_seated'), alert('b', 'table_unattended'), alert('c', 'daily_report'), alert('d', 'new_kind')]);
    expect(listed.map((a) => a.id)).toEqual(['b', 'c', 'd']);
  });

  describe('«ofitsiant kelmadi» for waiters (Sinov, camera_alerts_to_waiters)', () => {
    const now = Date.parse('2026-12-19T12:05:00Z');
    const unattended = (id: string, extra: Partial<{ to_waiters: true; table: string; kind: string }>, at = '2026-12-19T12:04:00Z'): ChangeEvent => ({
      seq: 1,
      type: 'alert.created',
      at,
      data: { id, kind: 'table_unattended', level: 'warn', ...extra },
    });
    const marked = { to_waiters: true as const, table: 'Stol 14-1' };

    it('names the table the kassa marked for waiters', () => {
      expect(unattendedForWaiters([unattended('a', marked)], new Set(), now)).toEqual([{ id: 'a', table: 'Stol 14-1', at: expect.any(String) }]);
    });
    it('stays silent on an unmarked alert — Namuna after the OTA, whose kassa does not send to waiters', () => {
      expect(unattendedForWaiters([unattended('a', {}), unattended('b', { table: 'Stol 14-1' })], new Set(), now)).toEqual([]);
    });
    it('is about unattended tables only, never another camera kind', () => {
      expect(unattendedForWaiters([unattended('a', { ...marked, kind: 'camera_offline' })], new Set(), now)).toEqual([]);
    });
    it('does not buzz twice, nor for one the manager already saw in the same page', () => {
      expect(unattendedForWaiters([unattended('a', marked)], new Set(['a']), now)).toEqual([]);
      const acked: ChangeEvent = { seq: 2, type: 'alert.acked', at: '', data: { id: 'a', by: 'Nodir' } };
      expect(unattendedForWaiters([unattended('a', marked), acked], new Set(), now)).toEqual([]);
    });
    it('lets an old backlog pass quietly when the phone wakes after a pause', () => {
      const old = new Date(now - UNATTENDED_FRESH_MS - 60_000).toISOString();
      expect(unattendedForWaiters([unattended('a', marked, old)], new Set(), now)).toEqual([]);
    });
    it('tells waiters «mehmon oʻtirdi» for a marked seating, and never mixes the two kinds', () => {
      const seated = unattended('s', { ...marked, kind: 'table_seated' });
      expect(seatedForWaiters([seated], new Set(), now)).toEqual([{ id: 's', table: 'Stol 14-1', at: expect.any(String) }]);
      // a seating is never an «ofitsiant kelmadi» (OTA 10 phones key on the kind too), and the other way round
      expect(unattendedForWaiters([seated], new Set(), now)).toEqual([]);
      expect(seatedForWaiters([unattended('a', marked)], new Set(), now)).toEqual([]);
      expect(seatedForWaiters([unattended('s', { kind: 'table_seated', table: 'Stol 14-1' })], new Set(), now)).toEqual([]); // unmarked
    });
  });

  it('shows waits as m:ss and a dash when the kassa had nothing to measure', () => {
    expect(duration(null)).toBe('—'); // no deliveries yet — not «0:00», which would read as instant service
    expect(duration(0)).toBe('0:00');
    expect(duration(192)).toBe('3:12');
    expect(duration(610)).toBe('10:10');
  });

  it('counts days in local time (the kassa groups alerts and ratings by its local day)', () => {
    const noon = new Date(2026, 11, 10, 12, 0).getTime();
    expect(localDay(0, noon)).toBe('2026-12-10');
    expect(localDay(-1, noon)).toBe('2026-12-09');
    expect(localDay(-10, noon)).toBe('2026-11-30'); // across a month
  });
});

describe('role names', () => {
  it('names known roles and shows a role newer than this app as the kassa sends it instead of crashing', () => {
    const t = (key: Key) => translate('uz', key);
    expect(roleLabel(t, 'admin')).toBe('Direktor');
    expect(roleLabel(t, 'barista')).toBe('barista');
  });

  it('names the cloud people by their cloud role, not «Direktor» (owner 2026-12-20: he is the super admin)', () => {
    const uz = (key: Key) => translate('uz', key);
    const ru = (key: Key) => translate('ru', key);
    expect(personRole(uz, { role: 'admin', cloud_role: 'superadmin' })).toBe('Super admin');
    expect(personRole(uz, { role: 'admin', cloud_role: 'owner' })).toBe('Biznes egasi');
    expect(personRole(ru, { role: 'admin', cloud_role: 'superadmin' })).toBe('Супер-админ');
    // The restaurant's own director (no cloud role, or null from an older answer) stays «Direktor».
    expect(personRole(uz, { role: 'admin' })).toBe('Direktor');
    expect(personRole(uz, { role: 'admin', cloud_role: null })).toBe('Direktor');
    expect(personRole(uz, { role: 'waiter' })).toBe('Ofitsiant');
  });
});

describe('staff management', () => {
  it('lets the director manage everyone and the manager only waiters and kitchen (as the kassa does)', () => {
    expect(manageableRoles({ id: 'a', name: 'Direktor', role: 'admin' })).toEqual(['waiter', 'cook', 'cashier', 'manager', 'admin']);
    expect(manageableRoles({ id: 'm', name: 'Menejer', role: 'manager' })).toEqual(['waiter', 'cook']);
    expect(manageableRoles({ id: 'c', name: 'Kassir', role: 'cashier' })).toEqual([]);
    expect(manageableRoles(null)).toEqual([]);
  });

  it('on the ladder-2 kassa lets each level manage only the levels below it (owner 2026-12-20): the manager adds cashiers', () => {
    expect(manageableRoles({ id: 'm', name: 'Menejer', role: 'manager' }, 2)).toEqual(['waiter', 'cook', 'cashier']);
    // A director no longer adds a director; the owner and super admin (directors from the cloud) do.
    expect(manageableRoles({ id: 'a', name: 'Direktor', role: 'admin' }, 2)).toEqual(['waiter', 'cook', 'cashier', 'manager']);
    expect(manageableRoles({ id: 'o', name: 'Egasi', role: 'admin', cloud_role: 'owner' }, 2)).toEqual(['waiter', 'cook', 'cashier', 'manager', 'admin']);
    expect(manageableRoles({ id: 's', name: 'Super', role: 'admin', cloud_role: 'superadmin' }, 2)).toEqual(['waiter', 'cook', 'cashier', 'manager', 'admin']);
    expect(manageableRoles({ id: 'c', name: 'Kassir', role: 'cashier' }, 2)).toEqual([]);
    expect(manageableRoles({ id: 'w', name: 'Ofitsiant', role: 'waiter' }, 2)).toEqual([]);
  });

  const draft = (patch: Partial<StaffDraft>): StaffDraft => ({ id: null, name: 'Ali', role: 'waiter', station: null, pin: '', active: true, phone: '', ...patch });

  it('gives a new waiter added by name + phone the phone\'s last 4 digits as PIN (owner 2026-12-20), as the import does', () => {
    expect(defaultPin(draft({ phone: '+998 90 123 45 67' }))).toBe('4567');
    expect(staffBody(draft({ phone: '90 123 45 67' })).pin).toBe('4567');
    expect(defaultPin(draft({ role: 'cook', phone: '901234567' }))).toBe('4567');
  });

  it('never makes phone digits the PIN of a cashier, manager or director, over a typed one, on an edit, or without a phone', () => {
    // A manager's phone digits would let anyone who knows the number take the account over (security review).
    expect(defaultPin(draft({ role: 'manager', phone: '901234567' }))).toBeNull();
    expect(defaultPin(draft({ role: 'admin', phone: '901234567' }))).toBeNull();
    expect(defaultPin(draft({ role: 'cashier', phone: '901234567' }))).toBeNull();
    expect(staffBody(draft({ phone: '901234567', pin: '8080' })).pin).toBe('8080');
    expect(defaultPin(draft({ id: 's1', phone: '901234567' }))).toBeNull();
    expect(defaultPin(draft({ phone: '12' }))).toBeNull();
    expect(staffBody(draft({})).pin).toBe('');
  });
});

describe('pairing', () => {
  const sent = async (installId?: string) => {
    const requests: HttpRequest[] = [];
    const api = createApi(async (req) => {
      requests.push(req);
      return { status: 200, body: { device_id: 'd', device_token: 't' } };
    }, {});
    await api.pair('123456', 'Telefon Redmi', 'phone', installId);
    return requests[0]?.body;
  };

  it('sends the phone install id so kassa 0.1.11 can revoke its older pairings (one entry per phone in «Qurilmalar»)', async () => {
    expect(await sent('dd96dec43fb81c97')).toEqual({ code: '123456', name: 'Telefon Redmi', kind: 'phone', install_id: 'dd96dec43fb81c97' });
  });

  it('leaves the key out when there is no id, rather than sending an empty one the kassa would match on', async () => {
    expect(await sent(undefined)).toEqual({ code: '123456', name: 'Telefon Redmi', kind: 'phone' });
    expect(await sent('')).not.toHaveProperty('install_id');
  });
});

describe('home for every role', () => {
  const paired = { ...EMPTY, server: { host: '192.168.1.10', port: 7070 }, deviceToken: 'd', staffToken: 't' };
  const all = { batches: true, staff: true, control: true, stopList: true };
  const none = { batches: false, staff: false, control: false, stopList: false };
  // Namuna: the kassa answered and switched nothing off.
  const on: ReadonlySet<string> = new Set();
  // 'barista': a role newer than this app — the kassa may send one.
  const person = (role: string) => ({ id: 's', name: 'A', role }) as Staff;

  it('never lands anyone on an empty screen: waiter and cook get their own, everyone else the hub with tiles', () => {
    for (const role of ['waiter', 'cook', 'cashier', 'manager', 'admin', 'barista']) {
      const staff = person(role);
      const target = routeFor({ ...paired, staff, mode: modeForRole(staff.role) });
      if (role === 'waiter') expect(target).toBe('waiter');
      else if (role === 'cook') expect(target).toBe('kitchen');
      else {
        expect(target).toBe('mode');
        // Even on the oldest kassa (no feature probes pass) the hub still offers both device modes.
        expect(hubTiles(staff, none, on)).toEqual(expect.arrayContaining(['waiter', 'kitchen']));
      }
    }
  });

  it('gives the manager the work done from the phone (owner: the manager does Zakupka), Zakupka first', () => {
    expect(hubTiles(person('manager'), all, on)).toEqual(['purchases', 'batches', 'stopList', 'staff', 'control', 'waiter', 'kitchen']);
    expect(hubTiles(person('admin'), all, on)).toEqual(['purchases', 'batches', 'stopList', 'staff', 'control', 'waiter', 'kitchen']);
  });

  it('hides what this kassa lacks (404) but keeps Zakupka, whose tile says which kassa it needs', () => {
    expect(hubTiles(person('manager'), none, on)).toEqual(['purchases', 'waiter', 'kitchen']);
  });

  it('shows the cashier no manager tiles (the kassa would refuse them)', () => {
    expect(hubTiles(person('cashier'), all, on)).toEqual(['waiter', 'kitchen']);
  });

  it('hides Zakupka and Zagotovka where the restaurant switched them off (owner 2026-12-20: stock lives elsewhere)', () => {
    const off = featuresOff({ ok: true, version: '0.1.19', restaurant: 'R', server_time: '', features_off: ['purchases', 'batches'] });
    expect(hubTiles(person('admin'), all, off)).toEqual(['stopList', 'staff', 'control', 'waiter', 'kitchen']);
    expect(hubTiles(person('manager'), all, featuresOff({ ok: true, version: '0.1.19', restaurant: 'R', server_time: '', features_off: ['batches'] }))).toEqual(
      ['purchases', 'stopList', 'staff', 'control', 'waiter', 'kitchen'],
    );
  });

  it('keeps everything on a kassa that sends no list (older kassa, Namuna)', () => {
    expect(hubTiles(person('manager'), all, featuresOff({ ok: true, version: '0.1.18', restaurant: 'R', server_time: '' }))).toContain('purchases');
    expect(hubTiles(person('manager'), all, featuresOff(undefined))).toContain('batches');
  });

  it('shows no switchable tile until the kassa has said, so one never vanishes under a finger; the waiter mode is always there', () => {
    expect(hubTiles(person('manager'), all, undefined)).toEqual(['staff', 'control', 'waiter']);
    expect(hubTiles(person('cashier'), all, undefined)).toEqual(['waiter']);
  });

  it('leaves Sinov only table and waiter control (owner 2026-12-25): Xodimlar, Nazorat and the waiter mode', () => {
    const off = new Set(['purchases', 'batches', 'kitchen', 'stoplist', 'sales', 'bron', 'report', 'bills', 'cashier']);
    for (const role of ['manager', 'admin']) expect(hubTiles(person(role), all, off)).toEqual(['staff', 'control', 'waiter']);
  });
});

describe('role chips in the Xodimlar form', () => {
  const roles = manageableRoles({ id: 'a', name: 'Direktor', role: 'admin' }, 2);

  it('offers every role where the restaurant switched nothing off (Namuna)', () => {
    expect(offeredRoles(roles, new Set())).toEqual(roles);
  });

  it('offers no cook and no cashier where iiko does the kitchen and the till; the waiter comes first', () => {
    expect(offeredRoles(roles, new Set(['kitchen', 'cashier']))).toEqual(['waiter', 'manager']);
    expect(offeredRoles(roles, undefined)).toEqual(['waiter', 'manager']);
  });

  it('keeps the role of a person who already has it, so opening the form never leaves them without one', () => {
    expect(offeredRoles(roles, new Set(['kitchen', 'cashier']), 'cook')).toEqual(['waiter', 'cook', 'manager']);
  });
});

describe('role chips for a new person', () => {
  const director = manageableRoles({ id: 'a', name: 'Direktor', role: 'admin' }, 2);
  const manager = manageableRoles({ id: 'm', name: 'Menejer', role: 'manager' }, 2);

  it('starts on «Menejer» for the director, who adds only managers (owner 2026-12-29); no other role is lost', () => {
    expect(newPersonRoles(offeredRoles(director, new Set()))).toEqual(['manager', 'waiter', 'cook', 'cashier']);
    expect(newPersonRoles(offeredRoles(director, new Set(['kitchen', 'cashier'])))).toEqual(['manager', 'waiter']);
  });

  it('starts the business owner on «Menejer» too, never on «Direktor»', () => {
    const owner = manageableRoles({ id: 'o', name: 'Egasi', role: 'admin', cloud_role: 'owner' }, 2);
    expect(newPersonRoles(owner)).toEqual(['manager', 'waiter', 'cook', 'cashier', 'admin']);
  });

  it('keeps the manager on «Ofitsiant»: a manager adds waiters and cooks and may not add managers', () => {
    expect(newPersonRoles(offeredRoles(manager, new Set()))).toEqual(['waiter', 'cook', 'cashier']);
  });
});

describe('kitchen home buttons', () => {
  const kassa = { batches: true, sales: true, stopList: true };

  it('gives a station cook Zagotovka, Stop-list and Sozlamalar — no «Sotuv» (owner 2026-12-10), even on a kassa that has it', () => {
    const shashlikchi = { id: 'k', name: 'Shashlikchi', role: 'cook', station: 'kabob' } as Staff;
    expect(kitchenActions(shashlikchi, kassa, new Set())).toEqual(['batches', 'stopList', 'settings']);
    expect(kitchenActions({ ...shashlikchi, station: null } as Staff, kassa, new Set())).not.toContain('sales');
  });

  it('keeps «Sotuv» for a manager or director using the device as «Oshxona ekrani»', () => {
    expect(kitchenActions({ id: 'm', name: 'Sardor', role: 'manager' } as Staff, kassa, new Set())).toEqual(['batches', 'sales', 'stopList', 'settings']);
  });

  it('always leaves Sozlamalar, so even an old kassa (no probes pass) has a way to log out', () => {
    expect(kitchenActions({ id: 'k', name: 'Oshpaz', role: 'cook' } as Staff, { batches: false, sales: false, stopList: false }, new Set())).toEqual([
      'settings',
    ]);
  });

  it('drops the cook\'s Zagotovka where the restaurant switched it off, keeping Stop-list and Sozlamalar', () => {
    const cook = { id: 'k', name: 'Oshpaz', role: 'cook', station: 'oshxona' } as Staff;
    expect(kitchenActions(cook, kassa, new Set(['batches']))).toEqual(['stopList', 'settings']);
    expect(kitchenActions(cook, kassa, new Set(['batches', 'stoplist']))).toEqual(['settings']);
  });
});

describe('Zakupka tile (kassa 0.1.11)', () => {
  it('says «kassani yangilang» only on a 404; a probe on its way or an error still opens the screen, which explains', () => {
    expect(purchasesTile('no')).toEqual({ note: 'hub.purchasesUnsupported', opens: false });
    expect(purchasesTile('yes')).toEqual({ note: 'hub.purchasesNote', opens: true });
    expect(purchasesTile('unknown')).toEqual({ note: 'hub.purchasesNote', opens: true });
  });
});

describe('director report: counter sales (kassa 0.1.11)', () => {
  const sales = { orders_closed: 3, total: 450_000, discounts: 0, service: 0, by_method: [], by_waiter: [], open_orders: 0, open_total: 0 };
  it('reads them as part of the total (never added to it) and shows no line on an older kassa that omits the keys', () => {
    expect(counterSales({ ...sales, counter_sales: 4, counter_total: 120_000 } as DailyReport['sales'])).toEqual({ count: 4, total: 120_000 });
    expect(counterSales(sales as DailyReport['sales'])).toBeNull();
    expect(counterSales({ ...sales, counter_sales: 0, counter_total: 0 } as DailyReport['sales'])).toEqual({ count: 0, total: 0 });
  });
});


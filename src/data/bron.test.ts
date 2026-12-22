import type { ChangeEvent, MenuItem, Reservation, Staff, Table, Zone } from './contract';
import {
  bronCartKey,
  bronDays,
  bronFromParams,
  bronAddParams,
  bronAddTo,
  bronParams,
  canBook,
  canCancelBron,
  canSetWarn,
  freeForArrival,
  headerOf,
  hhmm,
  splitTime,
  isLaterDay,
  orderableLater,
  stepWarn,
  toReservationPatch,
  toReservationRequest,
  warnParts,
  type BronHeader,
} from './bron';
import { seatedForMe, staleRoots } from './changes';

const staff = (role: Staff['role'], id: string = role): Staff => ({ id, name: id, role }) as Staff;
const bron = (createdBy: string): Reservation => ({ id: 'r1', created_by: createdBy }) as Reservation;
const header: BronHeader = { tableId: 't5', tableName: '5', zoneName: '1-zal', day: '2026-12-12', time: '16:00', guests: 10, note: " Tug'ilgan kun " };

describe('«Bron» rights (kassa 0.1.14)', () => {
  it('waiter, cashier, manager and director book; a cook does not', () => {
    expect(['waiter', 'cashier', 'manager', 'admin', 'cook'].map((r) => canBook(staff(r as Staff['role'])))).toEqual([true, true, true, true, false]);
  });
  it('only the booker among waiters cancels (another waiter would get 403); cashier, manager, director always', () => {
    expect(canCancelBron(staff('waiter', 'w1'), bron('w1'))).toBe(true);
    expect(canCancelBron(staff('waiter', 'w2'), bron('w1'))).toBe(false);
    expect(canCancelBron(staff('cashier'), bron('w1'))).toBe(true);
    expect(canCancelBron(staff('manager'), bron('w1'))).toBe(true);
  });
  it('only a manager or the director sets how early a table warns', () => {
    expect([canSetWarn(staff('manager')), canSetWarn(staff('admin')), canSetWarn(staff('waiter')), canSetWarn(staff('cashier'))]).toEqual([true, true, false, false]);
  });
});

describe('«Bron» form', () => {
  it('offers seven days from the kassa today, across a month end', () => {
    expect(bronDays('2026-12-29', 4)).toEqual(['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01']);
  });
  it('writes the time zero-padded, as the kassa stores it', () => {
    expect(hhmm(9, 5)).toBe('09:05');
  });
  it('a retried booking keeps its key (one bron); any header change is another cart, never the old bron', () => {
    expect(bronCartKey(header)).toBe(bronCartKey({ ...header }));
    expect(bronCartKey({ ...header, time: '17:00' })).not.toBe(bronCartKey(header));
    expect(bronCartKey({ ...header, tableId: 't6' })).not.toBe(bronCartKey(header));
  });
  it('posts header and dishes in one call; an empty note is left out; no dishes is allowed', () => {
    const cart = { ref: 'ref-1', lines: [{ key: 'k', menuItemId: 'm', portionId: 'p1', nameUz: 'Somsa', nameRu: 'Самса', label: '1 dona', price: 8000, qty: 3, comment: '' }] };
    expect(toReservationRequest(header, cart)).toEqual({
      client_ref: 'ref-1', table_id: 't5', day: '2026-12-12', time: '16:00', guests: 10, note: "Tug'ilgan kun", items: [{ portion_id: 'p1', qty: 3, comment: '' }],
    });
    expect(toReservationRequest({ ...header, note: '  ' }, { ref: 'r', lines: [] })).toEqual({ client_ref: 'r', table_id: 't5', day: '2026-12-12', time: '16:00', guests: 10, items: [] });
  });
  it('round-trips through the menu route, and anything else stays an order menu', () => {
    expect(bronFromParams(bronParams(header))).toEqual(header);
    expect(bronFromParams({ id: 'order-1' })).toBeNull();
    expect(bronFromParams({ ...bronParams(header), guests: '0' })).toBeNull();
    expect(bronFromParams({ ...bronParams(header), time: '4pm' })).toBeNull();
  });
  it('still opens a menu route from the first Bron OTA (no zone in its params): the title just has no hall', () => {
    const { zoneName: _zone, ...older } = bronParams(header);
    expect(bronFromParams(older)).toEqual({ ...header, zoneName: '' });
  });
  it("offers today's sold-out dish for a later day (the kassa re-checks the stop-list at «Keldi»), never for today", () => {
    const somsa = { id: 's', active: false, stopped: true } as MenuItem;
    const off = { id: 'o', active: false, stopped: false } as MenuItem;
    expect(isLaterDay('2026-12-12', '2026-12-11')).toBe(true);
    expect(isLaterDay('2026-12-11', '2026-12-11')).toBe(false);
    // Kassa today not known yet: treat it as today (the stop-list holds) rather than offer a sold-out dish.
    expect(isLaterDay('2026-12-12', undefined)).toBe(false);
    expect(orderableLater(somsa)).toMatchObject({ active: true, stopped: false });
    // Switched off by the admin is off the menu for any day (the kassa answers item_inactive).
    expect(orderableLater(off)).toBe(off);
  });
});

describe('«Bron» edit and dishes added later (kassa 0.1.14)', () => {
  const booked = {
    id: 'r9', table_id: 't5', table_name: '5', zone_name: '1-zal', day: '2026-12-12', time: '16:00', guests: 10, note: "Tug'ilgan kun",
  } as Reservation;
  it('the edit form starts from the bron as booked and sends only what changed (an emptied note clears it)', () => {
    const before = headerOf(booked);
    expect(before).toEqual({ tableId: 't5', tableName: '5', zoneName: '1-zal', day: '2026-12-12', time: '16:00', guests: 10, note: "Tug'ilgan kun" });
    expect(toReservationPatch(before, { ...before, time: '18:30', note: '  ' })).toEqual({ time: '18:30', note: '' });
    expect(toReservationPatch(before, { ...before, tableId: 't7', tableName: '7', guests: 12 })).toEqual({ table_id: 't7', guests: 12 });
    // The unchanged day is never re-sent: the kassa refuses a past day, and a booked bron may be from yesterday.
    expect(toReservationPatch(before, { ...before, note: "Tug'ilgan kun " })).toBeNull();
  });
  it('the edit form shows the booked time (a kassa-set minute like :10 too), not the new-bron 19:00', () => {
    expect(splitTime('16:10')).toEqual({ hour: 16, minute: 10 });
    expect(splitTime('09:45')).toEqual({ hour: 9, minute: 45 });
    expect(splitTime('')).toEqual({ hour: 19, minute: 0 });
  });
  it('the add-dishes menu knows the bron (its header for the title and the stop-list day), a new bron menu does not', () => {
    const params = bronAddParams(booked);
    expect(bronAddTo(params)).toBe('r9');
    expect(bronFromParams(params)).toEqual(headerOf(booked));
    expect(bronAddTo(bronParams(header))).toBeNull();
  });
});

describe('«Bron» warning window (manager)', () => {
  it('shows the exact window the kassa holds, never rounded (90 min is 1 h 30 min, not 2 h)', () => {
    expect(warnParts(90)).toEqual({ hours: 1, minutes: 30 });
    expect(warnParts(180)).toEqual({ hours: 3, minutes: 0 });
  });
  it('steps a whole hour from any value, within 0…24 h', () => {
    expect([stepWarn(90, true), stepWarn(90, false)]).toEqual([120, 60]);
    expect([stepWarn(180, true), stepWarn(180, false)]).toEqual([240, 120]);
    expect([stepWarn(0, false), stepWarn(1440, true), stepWarn(1410, true)]).toEqual([0, 1440, 1440]);
  });
});

describe('«Keldi» when the bron table has a bill', () => {
  it('offers only tables without a bill and without a warning bron (the walk-ins keep theirs)', () => {
    const table = (id: string, busy: boolean, warn: boolean | null): Table =>
      ({ id, name: id, seats: 4, open_order: busy ? { id: 'o', total: 0, waiter_id: 'w', waiter_name: 'W', opened_at: '' } : null, reservation: warn === null ? undefined : ({ warn } as Table['reservation']) }) as Table;
    const zones: Zone[] = [{ id: 'z', name: '1-zal', sort: 1, tables: [table('a', true, null), table('b', false, true), table('c', false, false), table('d', false, null)] }];
    expect(freeForArrival(zones).map((x) => x.table.id)).toEqual(['c', 'd']);
  });
  it("lists the bron's own hall first, the other halls after in the kassa's order", () => {
    const table = (id: string): Table => ({ id, name: id, seats: 4, open_order: null }) as Table;
    const zones: Zone[] = [
      { id: 'z1', name: '1-zal', sort: 1, tables: [table('a')] },
      { id: 'z2', name: '2-zal', sort: 2, tables: [table('b')] },
      { id: 'z3', name: 'Hovli', sort: 3, tables: [table('c')] },
    ];
    expect(freeForArrival(zones, 'Hovli').map((x) => x.table.id)).toEqual(['c', 'a', 'b']);
    expect(freeForArrival(zones, null).map((x) => x.table.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('«Bron» on the feed', () => {
  const seated = (notify: string, by: string, order = 'o1'): ChangeEvent =>
    ({ seq: 1, type: 'reservation.seated', at: '', data: { reservation: { id: 'r1' }, order_id: order, table_name: '5', by_id: by, by_name: by, at: '14:05', notify, message: 'm' } }) as ChangeEvent;
  it('tells the booker once per bill, not when they opened it themselves, and not another waiter', () => {
    expect(seatedForMe([seated('w1', 'w2')], 'w1', new Set())).toHaveLength(1);
    expect(seatedForMe([seated('w1', 'w1')], 'w1', new Set())).toHaveLength(0);
    expect(seatedForMe([seated('w1', 'w2')], 'w3', new Set())).toHaveLength(0);
    expect(seatedForMe([seated('w1', 'w2')], 'w1', new Set(['r1:o1']))).toHaveLength(0);
    expect(seatedForMe([seated('w1', 'w2', 'o2')], 'w1', new Set(['r1:o1']))).toHaveLength(1);
  });
  it('redraws the hall on bron changes, the bills on «Keldi», and never refetches the director report', () => {
    const ev = (type: string) => ({ seq: 1, type, at: '', data: {} }) as unknown as ChangeEvent;
    expect([...staleRoots([ev('reservation.created')])].sort()).toEqual(['reservations', 'tables']);
    expect(staleRoots([ev('reservation.arrived')])).toEqual(new Set(['reservations', 'tables', 'orders', 'order', 'queue']));
    expect(staleRoots([ev('reservation.seated'), ev('reservation.cancelled')]).has('report')).toBe(false);
  });
});

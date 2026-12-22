import type { DishDay, Staff, StationDay } from './contract';
import { canVoidWriteOff, canWriteOff, daysOn, dishOnDay, previousDay, toSpisatRequest, unwritten, writeOffDays } from './spisat';

const staff = (role: Staff['role'], station: string | null = null): Staff => ({ id: role, name: role, role, station }) as Staff;
const dish = (qoldi: number): DishDay =>
  ({ menu_item_id: 'mi-somsa', name_uz: 'Jizzax somsa', jami: 10, sotildi: 10 - qoldi, spisat: 0, qoldi, hisobsiz: Math.max(qoldi, 0) }) as DishDay;

describe('«Spisat» rights (kassa 0.1.13)', () => {
  it('the cook writes off only today; a manager or the director also yesterday, and only they cancel', () => {
    expect(writeOffDays(staff('cook', 'tandir'), '2026-12-11')).toEqual(['2026-12-11']);
    expect(writeOffDays(staff('manager'), '2026-12-11')).toEqual(['2026-12-11', '2026-12-10']);
    expect(writeOffDays(staff('admin'), '2026-12-11')).toEqual(['2026-12-11', '2026-12-10']);
    expect([canVoidWriteOff(staff('cook', 'tandir')), canVoidWriteOff(staff('manager')), canVoidWriteOff(staff('admin'))]).toEqual([false, true, true]);
  });

  it('waiters and the cashier have no «Spisat» (the kassa would say 403)', () => {
    expect([canWriteOff(staff('waiter')), canWriteOff(staff('cashier')), canWriteOff(null)]).toEqual([false, false, false]);
    expect([canWriteOff(staff('cook', 'kabob')), canWriteOff(staff('manager'))]).toEqual([true, true]);
  });

  it('«yesterday» is calendar arithmetic, across a month and a year', () => {
    expect(previousDay('2026-12-11')).toBe('2026-12-10');
    expect(previousDay('2026-12-01')).toBe('2026-11-30');
    expect(previousDay('2027-01-01')).toBe('2026-12-31');
  });
});

describe('«Spisat» request', () => {
  it('«Hammasi» sends the number the cook saw, with the day on screen and the reason', () => {
    expect(toSpisatRequest(dish(7), '2026-12-10', { all: true }, '  Kuyib ketdi ', 'ref-1')).toEqual({
      menu_item_id: 'mi-somsa', qty: 7, day: '2026-12-10', client_ref: 'ref-1', reason: 'Kuyib ketdi',
    });
  });

  it('a typed part must be a whole number from 1 to what is left; no reason sends no reason key', () => {
    expect(toSpisatRequest(dish(7), '2026-12-10', { all: false, qty: '3' }, '', 'r')).toEqual({ menu_item_id: 'mi-somsa', qty: 3, day: '2026-12-10', client_ref: 'r' });
    for (const bad of ['', '0', '8', '2,5', '-1', 'uch']) expect(toSpisatRequest(dish(7), '2026-12-10', { all: false, qty: bad }, '', 'r')).toBeNull();
  });

  it('nothing to write off when nothing is left or more was sold than written down', () => {
    expect(toSpisatRequest(dish(0), '2026-12-10', { all: true }, '', 'r')).toBeNull();
    expect(toSpisatRequest(dish(-2), '2026-12-10', { all: true }, '', 'r')).toBeNull();
  });
});

describe('station days on screen', () => {
  it('shows one date, without stations that tracked nothing; a negative qoldi reads «zagotovka yozilmagan: N»', () => {
    const day = (d: string, station: string, items: DishDay[]): StationDay =>
      ({ day: d, station, status: 'open', final: false, closed_at: null, closed_by: null, spisat: 0, hisobsiz: 0, items }) as StationDay;
    const all = [day('2026-12-11', 'tandir', [dish(2)]), day('2026-12-11', 'kabob', []), day('2026-12-10', 'tandir', [dish(1)])];
    expect(daysOn(all, '2026-12-11').map((d) => d.station)).toEqual(['tandir']);
    expect([unwritten(-3), unwritten(0), unwritten(4)]).toEqual([3, null, null]);
  });
});

describe('an open «Spisat» sheet', () => {
  const day = (d: string, items: DishDay[]): StationDay =>
    ({ day: d, station: 'tandir', status: 'open', final: false, closed_at: null, closed_by: null, spisat: 0, hisobsiz: 0, items }) as StationDay;
  it('keeps the day it was opened on when a refetch after midnight moves «today» (never writes off another day)', () => {
    // Opened on «Kecha» (Dec 9) with 4 left; after midnight the list starts at Dec 11 and Dec 10 also has this dish.
    const opened = dish(4);
    const after = [day('2026-12-11', [dish(9)]), day('2026-12-10', [dish(6)]), day('2026-12-09', [dish(4)])];
    const current = dishOnDay(after, '2026-12-09', opened);
    expect(current.qoldi).toBe(4);
    expect(toSpisatRequest(current, '2026-12-09', { all: true }, '', 'r1')).toMatchObject({ day: '2026-12-09', qty: 4 });
  });
  it('shows the fresh count after a sale or a refused «too many», so «Hammasi (N)» sends what is left now', () => {
    expect(dishOnDay([day('2026-12-10', [dish(2)])], '2026-12-10', dish(5)).qoldi).toBe(2);
  });
  it('falls back to the opened row when its day has left the list', () => {
    expect(dishOnDay([day('2026-12-11', [dish(9)])], '2026-12-03', dish(4)).qoldi).toBe(4);
  });
});

import type { OtkazRow } from './contract';
import { canRevoke, flatPages, isCookedOtkaz, knownDeviceKind, knownOtkaz, otkazKind, serviceChange } from './oversight';

const row = (action: string, details: unknown, extra: Partial<OtkazRow> = {}): OtkazRow => ({
  id: 1, at: '2026-12-11T10:00:00Z', action, staff_name: 'Admin', entity: null, entity_id: null, table: null, name: null, qty: null,
  amount: null, reason: null, details, ...extra,
});

describe('«Otkaz» rows (kassa 0.1.15 audit)', () => {
  it('a dish voided after it was cooked is the loss («otkaz»); before cooking it is a plain cancel', () => {
    // The director looks for the money lost on refused dishes: only `details.from` ready / served says that.
    expect(otkazKind(row('item.void', { order_id: 'o', from: 'ready' }))).toBe('cooked');
    expect(otkazKind(row('item.void', { order_id: 'o', from: 'served' }))).toBe('cooked');
    expect(otkazKind(row('item.void', { order_id: 'o', from: 'new' }))).toBe('dish');
    expect(otkazKind(row('item.void', { order_id: 'o', from: 'started' }))).toBe('dish');
    // An older kassa's row without details (or unreadable ones) is never claimed as cooked.
    expect(isCookedOtkaz(row('item.void', null))).toBe(false);
    expect(isCookedOtkaz(row('item.void', ['ready']))).toBe(false);
    expect(isCookedOtkaz(row('order.void', { from: 'ready' }))).toBe(false);
  });

  it('a discount taken off reads apart from one given; a row with no details is a discount given', () => {
    expect(otkazKind(row('order.discount', { kind: null }))).toBe('discountOff');
    expect(otkazKind(row('order.discount', { kind: 'pct' }))).toBe('discount');
    expect(otkazKind(row('order.discount', null))).toBe('discount');
  });

  it('names every action the contract lists and skips the ones it does not know (more may come)', () => {
    const actions = ['order.void', 'order.service_pct', 'station.sale_void', 'stock.spisat_void', 'ombor.spisat_void', 'purchase.voided'];
    expect(actions.map((a) => otkazKind(row(a, null)))).toEqual(['bill', 'service', 'sale', 'spisat', 'ombor', 'purchase']);
    const rows = [row('item.void', { from: 'ready' }, { id: 3 }), row('device.revoked', null, { id: 2 }), row('order.void', null, { id: 1 })];
    expect(knownOtkaz(rows).map(({ row: r, kind }) => [r.id, kind])).toEqual([[3, 'cooked'], [1, 'bill']]);
  });

  it('a lowered service percent shows old → new only when the row carries both numbers', () => {
    expect(serviceChange(row('order.service_pct', { old: 10, new: 5 }))).toEqual({ from: 10, to: 5 });
    expect(serviceChange(row('order.service_pct', { old: '10', new: 5 }))).toBeNull();
    expect(serviceChange(row('order.service_pct', null))).toBeNull();
  });
});

describe('paging and devices', () => {
  it('pages join in order (each page is newest first already); no pages = empty', () => {
    expect(flatPages([{ items: [3, 2] }, { items: [1] }], (p) => p.items)).toEqual([3, 2, 1]);
    expect(flatPages<number, { items: number[] }>(undefined, (p) => p.items)).toEqual([]);
  });

  it('«Uzish» never on the phone in hand (the kassa says own_device) nor on one already unpaired', () => {
    expect(canRevoke({ this_device: false, revoked_at: null })).toBe(true);
    expect(canRevoke({ this_device: true, revoked_at: null })).toBe(false);
    expect(canRevoke({ this_device: false, revoked_at: '2026-12-11T10:00:00Z' })).toBe(false);
  });

  it('a device kind newer than this app is shown as the kassa sends it', () => {
    expect(['phone', 'tablet', 'display', 'kiosk', 'camera'].map(knownDeviceKind)).toEqual(['phone', 'tablet', 'display', 'kiosk', 'camera']);
    expect(knownDeviceKind('printer')).toBeNull();
  });
});

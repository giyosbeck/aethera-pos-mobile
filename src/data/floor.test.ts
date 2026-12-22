import type { Table, TablesResponse } from './contract';
import { cameraRefresh, CAMERA_REFRESH_MS, staffSeated } from './floor';

describe('staffSeated — KULRANG tile', () => {
  it('greys a table only when the camera says staff sit there', () => {
    expect(staffSeated({ camera: 'xodim' })).toBe(true);
  });

  it('keeps the old look on a kassa without a camera (Namuna: no key) and for words the phone does not know', () => {
    expect(staffSeated({})).toBe(false);
    expect(staffSeated({ camera: 'tozalash' })).toBe(false);
  });
});

describe('cameraRefresh — a silent camera must not leave a table grey', () => {
  const floor = (...tables: Partial<Table>[]): TablesResponse => ({
    zones: [{ id: 'z', name: 'Zal', sort: 0, tables: tables.map((t, i) => ({ id: `t${i}`, name: `${i}`, seats: 4, open_order: null, ...t })) }],
  });

  it('re-reads the floor while any table carries a camera mark (the kassa drops it after 180 s without a push)', () => {
    expect(cameraRefresh(floor({}, { camera: 'xodim' }))).toBe(CAMERA_REFRESH_MS); // e2e 2026-12-20: stayed grey
  });

  it('does not poll without marks: Namuna, every mark cleared, or nothing loaded yet', () => {
    expect(cameraRefresh(floor({}, {}))).toBe(false);
    expect(cameraRefresh(undefined)).toBe(false);
  });
});

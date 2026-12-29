import type { Table, TablesResponse } from './contract';
import { cameraRefresh, CAMERA_REFRESH_MS, guestsWaiting, hallToTell, isLongName, staffSeated, waitingTables, wideTiles } from './floor';

describe('staffSeated — KULRANG tile', () => {
  it('greys a table only when the camera says staff sit there', () => {
    expect(staffSeated({ camera: 'xodim' })).toBe(true);
  });

  it('keeps the old look on a kassa without a camera (Namuna: no key) and for words the phone does not know', () => {
    expect(staffSeated({})).toBe(false);
    expect(staffSeated({ camera: 'tozalash' })).toBe(false);
  });
});

/**
 * A waiter who opens the app from a grouped notification lands on 27 tables that all say «Boʻsh» (Android 16, PM
 * 2026-12-26): the hall itself must say where the guests are.
 */
describe('guestsWaiting — guests sit, no waiter yet', () => {
  const bill = { id: 'o', total: 0, waiter_id: 'w', waiter_name: 'Sardor', opened_at: '' };

  it('reads the camera’s two words', () => {
    expect(guestsWaiting({ camera: 'kutmoqda', open_order: null })).toBe('waiting');
    expect(guestsWaiting({ camera: 'kechikdi', open_order: null })).toBe('late');
  });

  it('is over once a waiter opened the table, though the camera may still say it', () => {
    expect(guestsWaiting({ camera: 'kutmoqda', open_order: bill })).toBeNull();
    expect(guestsWaiting({ camera: 'kechikdi', open_order: bill })).toBeNull();
  });

  it('says nothing for staff, a word the phone does not know, or no camera (Namuna)', () => {
    expect(guestsWaiting({ camera: 'xodim', open_order: null })).toBeNull();
    expect(guestsWaiting({ camera: 'tozalash', open_order: null })).toBeNull();
    expect(guestsWaiting({ open_order: null })).toBeNull();
  });

  it('lists the late ones first, then in the order of the hall', () => {
    const table = (name: string, camera?: string): Table => ({ id: name, name, seats: 4, open_order: null, ...(camera ? { camera } : {}) });
    const data: TablesResponse = {
      zones: [
        { id: 'b', name: '2-zal', sort: 2, tables: [table('21', 'kutmoqda'), table('22', 'kechikdi')] },
        { id: 'a', name: '1-zal', sort: 1, tables: [table('11', 'kutmoqda'), table('12'), table('13', 'kechikdi'), { ...table('14', 'kechikdi'), open_order: bill }] },
      ],
    };
    expect(waitingTables(data.zones).map((t) => t.name)).toEqual(['13', '22', '11', '21']);
    expect(data.zones.map((zone) => zone.id)).toEqual(['b', 'a']); // the loaded list itself is left alone
    expect(waitingTables([])).toEqual([]);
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

/** Sinovʼs real names (PM 2026-12-26): a number broken in the middle is read as another table. */
describe('long table names', () => {
  const hall = (...names: string[]): TablesResponse => ({
    zones: [{ id: 'z', name: 'Zal', sort: 0, tables: names.map((name) => ({ id: name, name, seats: 4, open_order: null })) }],
  });
  const long = hall('Stol 7', 'Stol 106-107');

  it('knows which names do not fit one line of a tile', () => {
    expect(['Stol 7', 'Stol 14-1', '29'].filter(isLongName)).toEqual([]);
    expect(['Stol 106-107', 'Stol 49-50 taxminiy', 'Stol raqamsiz 13-kamera'].filter((name) => !isLongName(name))).toEqual([]);
  });

  it('gives them wide tiles on a narrow phone and with large text; three in a row elsewhere', () => {
    expect(wideTiles(long, 402, 1)).toBe(false);
    expect(wideTiles(long, 411, 1)).toBe(false);
    // «raqamsiz» would fit here by 5 points in the iPhone's letters; an Android phone brings its own.
    expect(wideTiles(long, 393, 1)).toBe(true);
    expect(wideTiles(long, 360, 1)).toBe(true);
    expect(wideTiles(long, 411, 1.3)).toBe(true);
  });

  it('leaves a hall of short names three in a row at any size, and waits for the list', () => {
    expect(wideTiles(hall('Stol 7', 'Stol 14-1'), 360, 3)).toBe(false);
    expect(wideTiles(undefined, 360, 3)).toBe(false);
  });
});

describe('hallToTell — each hall of Namuna counts its tables from 1', () => {
  const zone = (id: string, name: string, ...tables: string[]) =>
    ({ id, name, sort: 1, tables: tables.map((t) => ({ id: `${id}-${t}`, name: t, seats: 4, open_order: null })) });
  const data: TablesResponse = { zones: [zone('a', '1-zal', '1', '2'), zone('b', 'Soʻrilar', '2', '7')] };

  it('names the hall only where the number stands in another hall too', () => {
    expect(hallToTell(data, 'a-2')).toBe('1-zal');
    expect(hallToTell(data, 'b-2')).toBe('Soʻrilar');
    // Sinov's names are unique: nothing is added to them.
    expect(hallToTell(data, 'b-7')).toBeNull();
  });

  it('says nothing while the list is not here, or for a table no longer in it', () => {
    expect(hallToTell(undefined, 'a-2')).toBeNull();
    expect(hallToTell(data, 'gone')).toBeNull();
  });
});

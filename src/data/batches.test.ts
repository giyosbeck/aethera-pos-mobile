import { batchDishes, canBatch, canPrice, emptyLine, formatQty, formFromTemplate, parseQtyMilli, pickProduct, pickerList, productOf, toBatchRequest, withSpoken } from './batches';
import type { Batch, MenuItem } from './contract';
import { ru, uz } from '../i18n/dictionary';

const item = (id: string, station: MenuItem['station']): MenuItem => ({ id, name_uz: id, name_ru: id, station, target_min: 10, active: true, portions: [] });
const line = (name: string, qty: string, unit = 'kg', price = '') => ({ name, unit, qty, price });
// The kassa's list (`/v1/stock-items`): what the manager bought.
const products = [
  { id: 'p1', name: "Go'sht", unit: 'kg' },
  { id: 'p2', name: 'Piyoz', unit: 'kg' },
  { id: 'p3', name: 'Tuxum', unit: 'dona' },
];

describe('«Zagotovka» (kassa 0.1.7)', () => {
  it('lets the preparer, the manager and the director record a batch — never a waiter or the cashier', () => {
    // The kassa answers 403 to a waiter and to the cashier (the cashier keeps the kassa «Tannarx» screen).
    expect(canBatch({ id: 'k', name: 'Zagotovkachi', role: 'cook', station: 'kabob' })).toBe(true);
    expect(canBatch({ id: 'm', name: 'Sardor', role: 'manager' })).toBe(true);
    expect(canBatch({ id: 'a', name: 'Direktor', role: 'admin' })).toBe(true);
    expect(canBatch({ id: 'c', name: 'Kassir', role: 'cashier' })).toBe(false);
    expect(canBatch({ id: 'w', name: 'Aziz', role: 'waiter' })).toBe(false);
    expect(canBatch(null)).toBe(false);
    // Only the stations that prepare ahead (owner 2026-12-10); a cook with no station keeps it (the dishes are limited).
    expect(canBatch({ id: 's', name: 'Salatchi', role: 'cook', station: 'salat' })).toBe(false);
    expect(canBatch({ id: 'b', name: 'Barmen', role: 'cook', station: 'bar' })).toBe(false);
    expect(canBatch({ id: 't', name: 'Somsachi', role: 'cook', station: 'tandir' })).toBe(true);
    expect(canBatch({ id: 'o', name: 'Oshpaz', role: 'cook', station: null })).toBe(true);
    // Money: the cook never sees or types a price (the kassa sends none and refuses one); the bosses do.
    expect(canPrice({ id: 'k', name: 'Zagotovkachi', role: 'cook', station: 'kabob' })).toBe(false);
    expect(canPrice({ id: 'm', name: 'Sardor', role: 'manager' })).toBe(true);
  });

  it("offers a station cook only the station's dishes, everyone else the preparing stations' — never a salad or drink", () => {
    const menu = [item('qiyma', 'kabob'), item('somsa', 'tandir'), item('osh', 'oshxona'), item('olivye', 'salat'), item('choy', 'bar')];
    expect(batchDishes(menu, 'kabob').map((i) => i.id)).toEqual(['qiyma']);
    expect(batchDishes(menu, null).map((i) => i.id)).toEqual(['qiyma', 'somsa', 'osh']);
    expect(batchDishes(menu, 'salat')).toEqual([]);
  });

  it('reads amounts the way the kassa does: thousandths, comma or dot, never a float rounding error', () => {
    expect(parseQtyMilli('12')).toBe(12_000);
    expect(parseQtyMilli('12,5')).toBe(12_500);
    expect(parseQtyMilli('0.250')).toBe(250);
    expect(parseQtyMilli(' 1 000 ')).toBe(1_000_000);
    expect(parseQtyMilli('0,1')).toBe(100); // 0.1 kg is exactly 100, not 100.00000000000001
    for (const bad of ['', '0', '-1', '1,2345', 'abc', '1.2.3', ',']) expect(parseQtyMilli(bad)).toBeNull();
    // What the phone shows back is what it would send again.
    expect(formatQty(12_500)).toBe('12,5');
    expect(formatQty(250)).toBe('0,25');
    expect(formatQty(3_000)).toBe('3');
    expect(parseQtyMilli(formatQty(12_345))).toBe(12_345);
  });

  it('opens a dish with its last batch as picked list items (portions left to ask), or one empty line for the first one', () => {
    const template = {
      menu_item_id: 'qiyma',
      name: 'Qiyma',
      pieces: 100,
      lines: [
        { name: 'goʻsht', unit: 'kg', qty_milli: 12_000 }, // written differently: still the list's «Go'sht»
        { name: 'Piyoz', unit: 'kg', qty_milli: 3_500, unit_price: 6000 },
        { name: 'Ziravor', unit: 'kg', qty_milli: 100 }, // no longer on the list: left out, never sent as a typed name
      ],
    };
    // «Necha porsiya chiqdi?» is asked every time: last batch's 100 is not prefilled (owner 2026-12-10).
    expect(formFromTemplate(template, products)).toEqual({ pieces: '', lines: [line("Go'sht", '12'), line('Piyoz', '3,5', 'kg', '6000')] });
    expect(formFromTemplate(null, products)).toEqual({ pieces: '', lines: [emptyLine()] });
    // Nothing of the last batch left on the list: one empty line to pick into.
    expect(formFromTemplate({ ...template, lines: [template.lines[2]!] }, products).lines).toEqual([emptyLine()]);
  });

  it('puts spoken products into the form without a second line for one product', () => {
    const form = [line("Go'sht", '12', 'kg', '95000'), emptyLine(), line('Piyoz', '3,5')];
    const spoken = [line('Piyoz', '2'), line('Tuxum', '30', 'dona')];
    // Piyoz takes the amount said, Go'sht and its typed price stay, Tuxum is added, the blank line goes.
    expect(withSpoken(form, spoken)).toEqual([line("Go'sht", '12', 'kg', '95000'), line('Piyoz', '2'), line('Tuxum', '30', 'dona')]);
    expect(withSpoken([emptyLine()], [])).toEqual([emptyLine()]);
  });

  it('matches a product the way the kassa does, so the list item and its unit are found', () => {
    expect(productOf('  goʻsht ', products)?.unit).toBe('kg'); // case, spaces and the Uzbek apostrophe do not matter
    expect(productOf('tuxum', products)?.unit).toBe('dona');
    expect(productOf('Ziravor', products)).toBeNull();
  });

  it('empties the amount when the cook picks another product, so «10» eggs never become 10 kg of meat', () => {
    const eggs = { name: 'Tuxum', unit: 'dona', qty: '10', price: '' };
    expect(pickProduct(eggs, products[0]!)).toEqual({ name: "Go'sht", unit: 'kg', qty: '', price: '' });
    expect(pickProduct(eggs, products[2]!)).toEqual(eggs); // the same product again keeps what was typed
  });

  it("orders the picker: this dish's last batch first, then today's most used, then A–Z; search narrows it", () => {
    const today = [
      { lines: [{ name: 'Tuxum', unit: 'dona', qty_milli: 10_000 }] },
      { lines: [{ name: 'Tuxum', unit: 'dona', qty_milli: 5_000 }, { name: "Go'sht", unit: 'kg', qty_milli: 1_000 }] },
    ] as Batch[];
    const names = (list: { name: string }[]) => list.map((p) => p.name);
    expect(names(pickerList(products, [], []))).toEqual(["Go'sht", 'Piyoz', 'Tuxum']);
    expect(names(pickerList(products, [], today))).toEqual(['Tuxum', "Go'sht", 'Piyoz']);
    expect(names(pickerList(products, ['piyoz'], today))).toEqual(['Piyoz', 'Tuxum', "Go'sht"]);
    expect(names(pickerList(products, [], [], 'GOʻ'))).toEqual(["Go'sht"]);
    // Cooks type without the apostrophe: «gosht» still finds «Go'sht».
    expect(names(pickerList(products, [], [], 'gosht'))).toEqual(["Go'sht"]);
    expect(pickerList(products, [], [], 'baliq')).toEqual([]);
  });

  it('builds the request only when the kassa would accept it; a cook never sends a price', () => {
    const form = { menuItemId: 'qiyma', pieces: '100', lines: [line("Go'sht", '12', 'kg', '95000'), line('', '', 'kg'), line('Piyoz', '3')] };
    // The blank line is dropped; the cook's typed price is not sent (the kassa would answer 400 price_not_allowed).
    expect(toBatchRequest(form, 'ref-1', false, products)).toEqual({
      client_ref: 'ref-1',
      menu_item_id: 'qiyma',
      pieces: 100,
      lines: [
        { name: "Go'sht", unit: 'kg', qty_milli: 12_000 },
        { name: 'Piyoz', unit: 'kg', qty_milli: 3_000 },
      ],
    });
    // The director's price goes as typed; a blank price means «the latest zakupka» and is left out.
    expect(toBatchRequest(form, 'ref-1', true, products)?.lines).toEqual([
      { name: "Go'sht", unit: 'kg', qty_milli: 12_000, unit_price: 95_000 },
      { name: 'Piyoz', unit: 'kg', qty_milli: 3_000 },
    ]);
    // Nothing goes out half-filled: no pieces, a line without an amount, a bad price, no lines at all.
    expect(toBatchRequest({ ...form, pieces: '' }, 'r', false, products)).toBeNull();
    expect(toBatchRequest({ ...form, pieces: '100001' }, 'r', false, products)).toBeNull();
    expect(toBatchRequest({ ...form, lines: [line("Go'sht", '')] }, 'r', false, products)).toBeNull();
    expect(toBatchRequest({ ...form, lines: [line("Go'sht", '1', 'kg', '9,5')] }, 'r', true, products)).toBeNull();
    expect(toBatchRequest({ ...form, lines: [emptyLine()] }, 'r', false, products)).toBeNull();
  });

  it('saves only products of the kassa list, with its name and unit (owner: picked from zakupka, never typed)', () => {
    // A name that is not on the list cannot be saved, whatever unit the line carries.
    expect(toBatchRequest({ menuItemId: 'qiyma', pieces: '10', lines: [line('Ziravor', '1')] }, 'r', false, products)).toBeNull();
    // An empty list (nothing bought yet) saves nothing.
    expect(toBatchRequest({ menuItemId: 'qiyma', pieces: '10', lines: [line("Go'sht", '1')] }, 'r', false, [])).toBeNull();
    // The list's spelling and unit go out, not the line's: the kassa keeps one unit per product.
    expect(toBatchRequest({ menuItemId: 'qiyma', pieces: '10', lines: [line('tuxum', '30', 'kg')] }, 'r', false, products)?.lines).toEqual([
      { name: 'Tuxum', unit: 'dona', qty_milli: 30_000 },
    ]);
  });

  it('has every «Zagotovka» text in both languages', () => {
    const batchKeys = Object.keys(uz).filter((k) => k.startsWith('batch.'));
    expect(batchKeys.length).toBeGreaterThan(10);
    for (const key of batchKeys) expect(ru[key as keyof typeof ru]).toBeTruthy();
  });
});

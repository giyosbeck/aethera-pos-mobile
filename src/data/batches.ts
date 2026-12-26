import type { Batch, BatchRequest, BatchTemplate, MenuItem, Product, Staff } from './contract';
import { parseCount } from './sales';
import { useSupported } from './support';
import { useSection } from './version';
import { qtyMilliFor, type SpokenAmount } from './voice/products';

export const MAX_PIECES = 100_000;
const MAX_QTY_MILLI = 1_000_000_000;

/** The stations that prepare ahead (owner 2026-12-10: oshpaz, shashlikchi, somsachi; kassa 0.1.13 answers 409
 * `no_zagotovka` for any other). A salad or bar dish is made to order: no Zagotovka for it. */
export const ZAGOTOVKA_STATIONS: readonly string[] = ['oshxona', 'kabob', 'tandir'];

/**
 * «Zagotovka» (kassa 0.1.7): the preparer (a cook — the kassa keeps a station cook to their own dishes), the manager
 * and the director. Never a waiter, never the cashier: the kassa answers 403 (the cashier keeps its «Tannarx» screen).
 * A cook of another station (salatchi, barmen) has none; a cook with no station sees the preparing stations' dishes.
 */
export const canBatch = (staff: Staff | null) =>
  (staff?.role === 'cook' && (!staff.station || ZAGOTOVKA_STATIONS.includes(staff.station))) || staff?.role === 'manager' || staff?.role === 'admin';

/** Prices are typed and shown for the manager and the director only; a cook never gets money keys and may not send one. */
export const canPrice = (staff: Staff | null) => staff?.role === 'manager' || staff?.role === 'admin';

/** The dishes one may batch: of the preparing stations only, and of one station when a cook has it or a chip picks it. */
export const batchDishes = (items: MenuItem[], station: string | null) =>
  items.filter((i) => ZAGOTOVKA_STATIONS.includes(i.station) && (station === null || i.station === station));

/**
 * «12», «12,5», «0.250», «1 000» → thousandths (`qty_milli`), the way the kassa reads it: integer maths, at most three
 * decimals, more than zero. Anything else is null, so the form cannot send what the kassa would refuse.
 */
export function parseQtyMilli(text: string): number | null {
  const t = text.replace(/\s/g, '').replace(',', '.');
  if (!/^\d{1,7}(\.\d{1,3})?$/.test(t)) return null;
  const [whole = '0', frac = ''] = t.split('.');
  const milli = Number(whole) * 1000 + Number(frac.padEnd(3, '0'));
  return milli >= 1 && milli <= MAX_QTY_MILLI ? milli : null;
}

/** 12000 → «12», 12500 → «12,5», 250 → «0,25» (Uzbek decimal comma). */
export function formatQty(milli: number): string {
  const whole = Math.floor(milli / 1000);
  const frac = String(milli % 1000).padStart(3, '0').replace(/0+$/, '');
  return frac ? `${whole},${frac}` : String(whole);
}

/** The same product as the kassa sees it: spaces, case and the Uzbek apostrophes do not matter. */
const productKey = (name: string) => name.trim().split(/\s+/).join(' ').toLowerCase().replace(/[ʻ’‘`ʼ]/g, "'");

/**
 * The kassa's own product for a name (`/v1/batches` lines carry a name, no id; the kassa matches it like this). A batch
 * line is only ever a product of `/v1/stock-items` — what the manager bought (owner 2026-12-10: picked, never typed) —
 * and it brings its unit (the kassa keeps one unit per product; another is 400).
 */
export const productOf = (name: string, products: Product[]): Product | null =>
  products.find((p) => productKey(p.name) === productKey(name)) ?? null;

export type LineForm = { name: string; unit: string; qty: string; price: string };
/** No product yet: the cook picks one from the list (which also sets the unit). */
export const emptyLine = (): LineForm => ({ name: '', unit: '', qty: '', price: '' });
/** Another product empties the amount and price: «10» of eggs (dona) must not become 10 kg of meat. */
export const pickProduct = (line: LineForm, product: Product): LineForm =>
  productKey(line.name) === productKey(product.name)
    ? { ...line, name: product.name, unit: product.unit }
    : { name: product.name, unit: product.unit, qty: '', price: '' };

/**
 * The form a dish opens with: its last batch's products and amounts as picked list items, or one empty line for a
 * first batch. A last-batch product no longer on the list is left out rather than sent as a typed name. The portions
 * start empty (owner 2026-12-10: «Necha porsiya chiqdi?» is asked every time; yesterday's count is not today's).
 */
export function formFromTemplate(template: BatchTemplate | null, products: Product[]): { pieces: string; lines: LineForm[] } {
  if (!template) return { pieces: '', lines: [emptyLine()] };
  const lines = template.lines.flatMap((l) => {
    const product = productOf(l.name, products);
    if (!product) return [];
    return [{ ...pickProduct(emptyLine(), product), qty: formatQty(l.qty_milli), price: l.unit_price == null ? '' : String(l.unit_price) }];
  });
  return { pieces: '', lines: lines.length > 0 ? lines : [emptyLine()] };
}

/**
 * The picker's order: this dish's last batch first (in its order), then what today's batches used most, then A–Z;
 * `query` narrows by name, ignoring case and apostrophes: cooks type «gosht» for «Qoʻy goʻshti». (Matching a picked
 * product stays `productOf`, the kassa's own comparison.)
 */
export function pickerList(products: Product[], lastBatch: string[], today: Batch[], query = ''): Product[] {
  const last = lastBatch.map(productKey);
  const uses = today
    .flatMap((b) => b.lines)
    .reduce<Record<string, number>>((acc, l) => ({ ...acc, [productKey(l.name)]: (acc[productKey(l.name)] ?? 0) + 1 }), {});
  const rank = (p: Product) => {
    const i = last.indexOf(productKey(p.name));
    return i === -1 ? last.length : i;
  };
  const loose = (name: string) => productKey(name).replace(/'/g, '');
  const wanted = loose(query);
  return products
    .filter((p) => wanted === '' || loose(p.name).includes(wanted))
    .sort((a, b) => rank(a) - rank(b) || (uses[productKey(b.name)] ?? 0) - (uses[productKey(a.name)] ?? 0) || a.name.localeCompare(b.name));
}

const isBlank = (line: LineForm) => !line.name.trim() && !line.qty.trim() && !line.price.trim();

/** A spoken product as a form line: the amount in the product's unit, blank when the unit said does not fit it. */
export function spokenLine(product: Product, said: SpokenAmount | null): LineForm {
  const milli = qtyMilliFor(said, product.unit);
  return { ...pickProduct(emptyLine(), product), qty: milli === null ? '' : formatQty(milli) };
}

/**
 * The form after the cook spoke: a product already in it takes the spoken amount (its price stays), a new one is added
 * at the end, blank lines go. Never two lines for one product: said twice, the last one wins (the cook corrected it).
 */
export function withSpoken(lines: LineForm[], spoken: LineForm[]): LineForm[] {
  const last = spoken.filter((s, i) => !spoken.slice(i + 1).some((later) => productKey(later.name) === productKey(s.name)));
  const said = (line: LineForm) => last.find((s) => productKey(s.name) === productKey(line.name));
  const kept = lines.filter((l) => !isBlank(l)).map((l) => ({ ...l, qty: said(l)?.qty ?? l.qty }));
  const added = last.filter((s) => !kept.some((k) => productKey(k.name) === productKey(s.name)));
  const merged = [...kept, ...added];
  return merged.length > 0 ? merged : [emptyLine()];
}

/**
 * The form as `POST /v1/batches` wants it, or null while anything is missing or would be refused. Blank lines are
 * dropped. A price goes only from the manager/director and only when typed (blank = the latest zakupka price); a cook's
 * request never carries one (the kassa answers 400 `price_not_allowed`).
 */
export function toBatchRequest(
  form: { menuItemId: string; pieces: string; lines: LineForm[] },
  clientRef: string,
  withPrices: boolean,
  products: Product[],
): BatchRequest | null {
  const pieces = parseCount(form.pieces, 1, MAX_PIECES);
  const filled = form.lines.filter((l) => !isBlank(l));
  if (pieces === null || filled.length === 0) return null;
  const lines = filled.map((l) => {
    // Only a product of the kassa's list, with the list's own name and unit: never a typed name.
    const product = productOf(l.name, products);
    const qty = parseQtyMilli(l.qty);
    const typed = withPrices && l.price.trim() !== '';
    const price = typed ? parseCount(l.price, 0, MAX_QTY_MILLI) : null;
    if (!product || qty === null || (typed && price === null)) return null;
    const line = { name: product.name, unit: product.unit, qty_milli: qty };
    return typed && price !== null ? { ...line, unit_price: price } : line;
  });
  if (lines.some((l) => l === null)) return null;
  return { client_ref: clientRef, menu_item_id: form.menuItemId, pieces, lines: lines.filter((l) => l !== null) };
}

/**
 * «Zagotovka» shows only when the kassa answers `/v1/stock-items` (0.1.7+; 0.1.6 says 404 and «+N» stays) and the
 * restaurant did not switch it off (`batches`).
 */
export function useBatchesSupported(enabled: boolean): boolean {
  const on = useSection('batches') && enabled;
  return useSupported('batches', on) && on;
}

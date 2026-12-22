import { parseQtyMilli, productOf } from './batches';
import type { Product, PurchaseRequest } from './contract';
import { parseCount } from './sales';
import { useSupportState, type SupportState } from './support';

/** The units the kassa takes (a new product picks one; a listed product keeps its own). */
export const PURCHASE_UNITS = ['kg', 'l', 'dona', "bog'", 'pachka', 'qop', 'quti'] as const;
const MAX_PRICE = 1_000_000_000;
const MAX_NAME = 80;
const MAX_SUPPLIER = 80;
const MAX_NOTE = 300;
const MAX_REASON = 200;

export type PriceMode = 'unit' | 'total';
/**
 * «Zakupka» form: a listed product, or (`isNew`) a new name + unit; the price as typed, per unit or for the whole line.
 */
export type PurchaseForm = {
  product: Product | null;
  isNew: boolean;
  newName: string;
  newUnit: string;
  qty: string;
  priceMode: PriceMode;
  price: string;
  supplier: string;
  note: string;
};

export const emptyPurchase = (): PurchaseForm => ({
  product: null,
  isNew: false,
  newName: '',
  newUnit: '',
  qty: '',
  priceMode: 'unit',
  price: '',
  supplier: '',
  note: '',
});

/** qty × unit price, rounded half-up to whole so'm — the kassa's own `line_cost`. */
export const lineCost = (qtyMilli: number, unitPrice: number) => Math.floor((qtyMilli * unitPrice + 500) / 1000);
/** One unit's price from a line total, rounded half-up (3 kg for 100 000 → 33 333) — the kassa's `unit_price_of`. */
export const unitPriceOf = (total: number, qtyMilli: number) => Math.floor((total * 1000 + Math.floor(qtyMilli / 2)) / qtyMilli);

/**
 * The product this form is about: the picked one, or a typed name that is already on the list (the kassa would take it
 * as that product and keep its unit, so the phone sends its id instead), or null for a new product.
 */
export function chosenProduct(form: PurchaseForm, products: Product[]): Product | null {
  return form.product ?? (form.isNew && form.newName.trim() ? productOf(form.newName, products) : null);
}

/** The unit the amount is in: the product's own, or the one picked for a new product. */
export const unitOfForm = (form: PurchaseForm, products: Product[]) => chosenProduct(form, products)?.unit ?? form.newUnit;

/** Both prices for the form (the manager types one, sees the other), or null until amount and price are valid. */
export function pricePreview(form: PurchaseForm): { unitPrice: number; total: number } | null {
  const qty = parseQtyMilli(form.qty);
  const price = parseCount(form.price, 1, MAX_PRICE);
  if (qty === null || price === null) return null;
  return form.priceMode === 'unit' ? { unitPrice: price, total: lineCost(qty, price) } : { unitPrice: unitPriceOf(price, qty), total: price };
}

/**
 * The form as `POST /v1/purchases` wants it, or null while anything is missing or would be refused: a product (id) or a
 * new name with a unit, never both; an amount; exactly one price; supplier and note within the kassa's limits.
 */
export function toPurchaseRequest(form: PurchaseForm, clientRef: string, products: Product[]): PurchaseRequest | null {
  const qty = parseQtyMilli(form.qty);
  const price = parseCount(form.price, 1, MAX_PRICE);
  const supplier = form.supplier.trim();
  const note = form.note.trim();
  if (qty === null || price === null || supplier.length > MAX_SUPPLIER || note.length > MAX_NOTE) return null;
  // A total under 1 so'm per unit is refused by the kassa (e.g. 1 so'm for 3 kg).
  if (form.priceMode === 'total' && unitPriceOf(price, qty) < 1) return null;
  const known = chosenProduct(form, products);
  const name = form.newName.trim().split(/\s+/).join(' ');
  const unitOk = (PURCHASE_UNITS as readonly string[]).includes(form.newUnit);
  if (!known && (!form.isNew || name.length === 0 || name.length > MAX_NAME || !unitOk)) return null;
  const product = known ? { stock_item_id: known.id } : { name, unit: form.newUnit };
  const money = form.priceMode === 'unit' ? { unit_price: price } : { total: price };
  return { client_ref: clientRef, qty_milli: qty, ...product, ...money, ...(supplier ? { supplier } : {}), ...(note ? { note } : {}) };
}

/** A void needs a reason (1–200 characters) — the kassa keeps it in the audit log. */
export const voidReason = (text: string): string | null => {
  const reason = text.trim();
  return reason.length >= 1 && reason.length <= MAX_REASON ? reason : null;
};

/** «Zakupka» exists when the kassa answers `/v1/purchases` (0.1.11+); 404 = older kassa → «kassani yangilang». */
export const usePurchasesSupport = (enabled: boolean): SupportState => useSupportState('purchases', enabled);

/** Picking a listed product leaves «new product» mode; the amount and price stay (the same purchase, its product fixed). */
export const pickListed = (form: PurchaseForm, product: Product): PurchaseForm => ({ ...form, product, isNew: false, newName: '', newUnit: '' });
/** «Yangi mahsulot»: no listed product; the manager types the name and picks the unit. */
export const startNew = (form: PurchaseForm): PurchaseForm => ({ ...form, product: null, isNew: true });


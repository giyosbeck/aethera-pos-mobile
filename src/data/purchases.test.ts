import type { Product } from './contract';
import { emptyPurchase, lineCost, pickListed, pricePreview, startNew, toPurchaseRequest, unitPriceOf, voidReason, type PurchaseForm } from './purchases';

const products: Product[] = [
  { id: 'p-gosht', name: "Mol go'shti", unit: 'kg' },
  { id: 'p-tuxum', name: 'Tuxum', unit: 'dona' },
];
const form = (patch: Partial<PurchaseForm>): PurchaseForm => ({ ...emptyPurchase(), ...patch });
const beef = pickListed(emptyPurchase(), products[0]!);

describe('«Zakupka» prices (kassa 0.1.11 rounding)', () => {
  it('rounds like the kassa, so the total on the form is the total in the list after saving', () => {
    expect(lineCost(10_500, 95_000)).toBe(997_500); // 10,5 kg × 95 000
    expect(lineCost(1_500, 1)).toBe(2); // 1,5 so'm rounds half-up
    expect(unitPriceOf(100_000, 3_000)).toBe(33_333); // the contract's example: 3 kg for 100 000
    expect(unitPriceOf(5, 2_000)).toBe(3); // 2,5 so'm per unit rounds up
  });

  it('shows the other price as the manager types one (per unit or what was paid for all)', () => {
    expect(pricePreview({ ...beef, qty: '10,5', price: '95 000' })).toEqual({ unitPrice: 95_000, total: 997_500 });
    expect(pricePreview({ ...beef, qty: '3', priceMode: 'total', price: '100000' })).toEqual({ unitPrice: 33_333, total: 100_000 });
    expect(pricePreview({ ...beef, qty: '3', price: '' })).toBeNull();
  });
});

describe('«Zakupka» request', () => {
  it('sends a listed product by id with exactly one price form — never a name next to it', () => {
    expect(toPurchaseRequest({ ...beef, qty: '10,5', price: '95000', supplier: ' Ali aka ', note: '' }, 'ref-1', products)).toEqual({
      client_ref: 'ref-1',
      qty_milli: 10_500,
      stock_item_id: 'p-gosht',
      unit_price: 95_000,
      supplier: 'Ali aka',
    });
    expect(toPurchaseRequest({ ...beef, qty: '3', priceMode: 'total', price: '100000' }, 'ref-2', products)).toEqual({
      client_ref: 'ref-2',
      qty_milli: 3_000,
      stock_item_id: 'p-gosht',
      total: 100_000,
    });
  });

  it('creates a new product only with a name and a unit; a typed name already on the list goes as that product', () => {
    const fresh = startNew(emptyPurchase());
    expect(toPurchaseRequest({ ...fresh, newName: '  Pomidor ', newUnit: 'kg', qty: '3', price: '12000' }, 'r', products)).toMatchObject({
      name: 'Pomidor',
      unit: 'kg',
    });
    expect(toPurchaseRequest({ ...fresh, newName: 'Pomidor', newUnit: '', qty: '3', price: '12000' }, 'r', products)).toBeNull();
    // «mol goʻshti» in dona would be a 400 at the kassa (one unit per product): the phone sends the listed product.
    const typed = toPurchaseRequest({ ...fresh, newName: 'mol goʻshti', newUnit: 'dona', qty: '2', price: '95000' }, 'r', products);
    expect(typed).toMatchObject({ stock_item_id: 'p-gosht' });
    expect(typed).not.toHaveProperty('name');
  });

  it('refuses on the phone what the kassa would refuse', () => {
    expect(toPurchaseRequest(form({ qty: '3', price: '1000' }), 'r', products)).toBeNull(); // no product chosen
    expect(toPurchaseRequest({ ...beef, qty: '0', price: '1000' }, 'r', products)).toBeNull();
    expect(toPurchaseRequest({ ...beef, qty: '3', price: '0' }, 'r', products)).toBeNull(); // price 0 is refused
    expect(toPurchaseRequest({ ...beef, qty: '3', priceMode: 'total', price: '1' }, 'r', products)).toBeNull(); // < 1 so'm per kg
    expect(toPurchaseRequest({ ...beef, qty: '3', price: '1000', supplier: 'x'.repeat(81) }, 'r', products)).toBeNull();
    expect(toPurchaseRequest({ ...beef, qty: '3', price: '1000', note: 'x'.repeat(301) }, 'r', products)).toBeNull();
  });

  it('keeps the amount and price when the manager changes the product, and leaves «new product» mode', () => {
    const typing = { ...startNew(emptyPurchase()), newName: 'Pomidor', qty: '3', price: '12000' };
    expect(pickListed(typing, products[1]!)).toMatchObject({ product: products[1], isNew: false, newName: '', qty: '3', price: '12000' });
  });

  it('cancels only with a reason the kassa accepts (1–200 characters)', () => {
    expect(voidReason('  narx xato  ')).toBe('narx xato');
    expect(voidReason('   ')).toBeNull();
    expect(voidReason('x'.repeat(201))).toBeNull();
  });
});

import { spokenLine, toBatchRequest, withSpoken } from '../batches';
import type { Product } from '../contract';
import { parseProducts, parseSpokenCount, qtyMilliFor } from './products';

/**
 * «Zagotovka» by voice (owner 2026-12-10): the cook says what went into the batch, «5 kilo goʻsht, 2 kilo kartoshka».
 * Only products of the kassa's list come back (the same rule as the waiter's voice: what is not clearly on the list is
 * dropped, never offered), with the amount in the product's own unit. The quoted texts with a full stop are what the
 * phone's tinyasr really wrote for those phrases (emulator, 2026-12-10).
 */
const products: Product[] = [
  { id: 'p1', name: 'Mol goʻshti', unit: 'kg' },
  { id: 'p2', name: 'Qoʻy goʻshti', unit: 'kg' },
  { id: 'p3', name: 'Jigar', unit: 'kg' },
  { id: 'p4', name: 'Dumba yogʻi', unit: 'kg' },
  { id: 'p5', name: 'Piyoz', unit: 'kg' },
  { id: 'p6', name: 'Kartoshka', unit: 'kg' },
  { id: 'p7', name: 'Un', unit: 'qop' },
  { id: 'p8', name: 'Tuxum', unit: 'dona' },
  { id: 'p9', name: 'Ziravorlar', unit: 'pachka' },
  { id: 'p10', name: 'Paxta yogʻ', unit: 'litr' },
];

/** [product, thousandths of its unit, sure] per line: what the cook will see. */
const read = (text: string, list = products) =>
  parseProducts(text, list).map((l) => [l.product?.name ?? null, l.product ? qtyMilliFor(l.said, l.product.unit) : null, l.sure]);

describe('voice → Zagotovka products', () => {
  it('reads the owner’s example: a bare «goʻsht» with two meats on the list asks which one, never picks', () => {
    const lines = parseProducts('Besh kilo goʻsht, ikki kilo kartoshka.', products);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ heard: 'gosht', sure: false, said: { milli: 5_000, unit: 'kg' } });
    expect(lines[0]!.candidates.map((p) => p.name)).toEqual(['Mol goʻshti', 'Qoʻy goʻshti']);
    expect(read('Besh kilo goʻsht, ikki kilo kartoshka.')[1]).toEqual(['Kartoshka', 2_000, true]);
  });

  it('takes «goʻsht» for the one meat when the list has one: the possessive «-i» of the list name does not matter', () => {
    const oneMeat = products.filter((p) => p.name !== 'Qoʻy goʻshti');
    expect(read('Besh kilo goʻsht', oneMeat)).toEqual([['Mol goʻshti', 5_000, true]]);
    expect(read('ikki kilo dumba yogʻ', oneMeat)).toEqual([['Dumba yogʻi', 2_000, true]]);
  });

  it('reads the amount before or after the product, a half, and a full name over a shared word', () => {
    expect(read('Goʻsht besh kilo.', products.filter((p) => p.id !== 'p2'))).toEqual([['Mol goʻshti', 5_000, true]]);
    expect(read('Yarim kilo piyoz.')).toEqual([['Piyoz', 500, true]]);
    expect(read('bir yarim kilo jigar')).toEqual([['Jigar', 1_500, true]]);
    expect(read('2.5 kilo kartoshka')).toEqual([['Kartoshka', 2_500, true]]);
    expect(read('Mol goʻshti uch kilo, piyoz ikki kilo.')).toEqual([['Mol goʻshti', 3_000, true], ['Piyoz', 2_000, true]]);
    expect(read('besh kilo kartoshka ikki kilo piyoz')).toEqual([['Kartoshka', 5_000, true], ['Piyoz', 2_000, true]]);
  });

  it('converts grams to the product’s kilos; an amount in a unit that does not fit stays blank for the cook to type', () => {
    expect(read('300 gramm piyoz')).toEqual([['Piyoz', 300, true]]);
    expect(read('ikki yuz gramm jigar')).toEqual([['Jigar', 200, true]]);
    // «5 kilo» of eggs counted in pieces, «200 gramm» of spice counted in packs: the number would be a wrong amount.
    expect(read('besh kilo tuxum')).toEqual([['Tuxum', null, true]]);
    expect(read('200 gramm ziravor')).toEqual([['Ziravorlar', null, true]]);
    // No unit said: the number is in the product's own unit.
    expect(read('30 dona tuxum, ikki qop un')).toEqual([['Tuxum', 30_000, true], ['Un', 2_000, true]]);
    expect(read('piyoz uch')).toEqual([['Piyoz', 3_000, true]]);
    expect(read('bir litr paxta yogʻ')).toEqual([['Paxta yogʻ', 1_000, true]]);
  });

  it('drops what is not clearly a listed product, and chatter around it', () => {
    // tinyasr heard «jigar» as «jigash» and «ziravor» as «zina bosh»: too far off to guess; the cook picks by hand.
    expect(read('Bir yarim kilo jigash.')).toEqual([]);
    expect(read('200 gramm zina bosh.')).toEqual([]);
    // «Oʻn kilo un» came back without «un»: an amount alone is no product.
    expect(read('Oʻn kilo.')).toEqual([]);
    expect(read('ikki kilo pomidor')).toEqual([]);
    expect(read('Tulini tez zona.')).toEqual([]);
    expect(read('aka, besh kilo piyoz, xoʻp, boʻldi, rahmat')).toEqual([['Piyoz', 5_000, true]]);
  });

  it('gives the heard amount to whichever product the cook picks from a tie', () => {
    const [meat] = parseProducts('besh kilo goʻsht', products);
    expect(qtyMilliFor(meat!.said, 'kg')).toBe(5_000);
    expect(qtyMilliFor(meat!.said, 'dona')).toBeNull();
    expect(qtyMilliFor(null, 'kg')).toBeNull();
  });

  it('turns confirmed lines into form lines the kassa accepts, one line per product', () => {
    const spoken = parseProducts('Mol goʻshti uch kilo, piyoz ikki kilo, 300 gramm piyoz', products);
    const lines = withSpoken([], spoken.flatMap((l) => (l.product && l.sure ? [spokenLine(l.product, l.said)] : [])));
    // The last «piyoz» wins: the cook corrected himself.
    expect(lines).toEqual([
      { name: 'Mol goʻshti', unit: 'kg', qty: '3', price: '' },
      { name: 'Piyoz', unit: 'kg', qty: '0,3', price: '' },
    ]);
    // A unit that does not fit comes in blank: the batch cannot be saved until the cook types the amount.
    expect(spokenLine(products[7]!, { milli: 5_000, unit: 'kg' })).toEqual({ name: 'Tuxum', unit: 'dona', qty: '', price: '' });
    expect(toBatchRequest({ menuItemId: 'm', pieces: '40', lines }, 'r', false, products)?.lines).toEqual([
      { name: 'Mol goʻshti', unit: 'kg', qty_milli: 3_000 },
      { name: 'Piyoz', unit: 'kg', qty_milli: 300 },
    ]);
  });
});

describe('«Necha porsiya chiqdi?» by voice', () => {
  it('reads one whole number, as digits (what tinyasr writes) or words', () => {
    expect(parseSpokenCount('120.')).toBe(120);
    expect(parseSpokenCount('55.')).toBe(55);
    expect(parseSpokenCount('yuz yigirma')).toBe(120);
    expect(parseSpokenCount('ikki yuz ellik porsiya')).toBe(250);
    expect(parseSpokenCount('oltmish besh ta')).toBe(65);
    expect(parseSpokenCount('qirqta chiqdi')).toBe(40);
  });

  it('refuses anything but exactly one number: a misheard count goes straight into «bor son»', () => {
    expect(parseSpokenCount('yuz yigirma, yoʻq, yuz oʻttiz')).toBeNull();
    // A correction is not one number: «yuz, yoʻq, ellik» must not become 150 (the two numbers would join).
    expect(parseSpokenCount('yuz, yoʻq, ellik')).toBeNull();
    expect(parseSpokenCount('yigirma, yoʻq, besh')).toBeNull();
    expect(parseSpokenCount('net, 40')).toBeNull();
    expect(parseSpokenCount('Tulini tez zona.')).toBeNull();
    expect(parseSpokenCount('')).toBeNull();
    expect(parseSpokenCount('0')).toBeNull();
    expect(parseSpokenCount('2.5')).toBeNull();
    expect(parseSpokenCount('besh kilo goʻsht')).toBeNull();
  });
});

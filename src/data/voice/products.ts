import type { Product } from '../contract';
import { normalize } from './normalize';
import { readNumber } from './numbers';
import {
  ASK_FLOOR,
  chunksOf,
  FILLER,
  nearMenu,
  segmentsOf,
  similarity,
  SURE_FLOOR,
  SURE_GAP,
  type Token,
} from './parse';

/**
 * Voice «Zagotovka» → products of the kassa's list with amounts: «5 kilo goʻsht, 2 kilo kartoshka» (owner 2026-12-10).
 * Same rule as the waiter's voice order (`parse.ts`): only what is clearly a listed product comes back; words near no
 * product word and a weak fit are dropped, a word two products share («goʻsht» with mol and qoʻy) asks which one.
 */

/** The units a cook says, folded to one spelling; a product's own unit is folded the same way to compare. */
const UNITS: Record<string, string> = {
  kilo: 'kg', kg: 'kg', kilogramm: 'kg', kilogram: 'kg', kilogrammi: 'kg', kilosi: 'kg', kilodan: 'kg',
  gramm: 'g', gram: 'g', gr: 'g', g: 'g', grammi: 'g', grammdan: 'g',
  litr: 'l', l: 'l', litri: 'l', litrdan: 'l',
  dona: 'dona', donasi: 'dona', donadan: 'dona', sht: 'dona', shtuk: 'dona',
  qop: 'qop', qopi: 'qop', pachka: 'pachka', pachkasi: 'pachka', bog: 'bog', boglam: 'bog',
};
const unitKey = (unit: string) => {
  const folded = normalize(unit).replace(/\s/g, '');
  return UNITS[folded] ?? folded;
};

/** An amount as said: thousandths of `unit` (null = no unit said, the number is in the product's own unit). */
export type SpokenAmount = { milli: number; unit: string | null };

export type ProductLine = {
  /** The words this line came from, shown when two products fit equally. */
  heard: string;
  said: SpokenAmount | null;
  product: Product | null;
  /** false = two or more products fit equally well: the cook picks from `candidates`. */
  sure: boolean;
  /** The products that fit equally well (the best first; just it when `sure`). */
  candidates: Product[];
};

/** Tens above «ellik» and hundreds: `readNumber` (the waiter's counts, never over 99) has no need of them. */
const MORE_TENS: Record<string, number> = { oltmish: 60, yetmish: 70, sakson: 80, toqson: 90 };

/** A whole number at `words[at]`: digits, «oʻn ikki», «oltmish besh», «ikki yuz ellik». */
function readWhole(words: readonly string[], at: number): { value: number; used: number } | null {
  const tens = (i: number) => {
    const extra = MORE_TENS[words[i] ?? ''];
    if (extra === undefined) return readNumber(words, i);
    const unit = readNumber(words, i + 1);
    return unit && unit.value < 10 && unit.used === 1 ? { value: extra + unit.value, used: 2 } : { value: extra, used: 1 };
  };
  if (/^\d{4,5}$/.test(words[at] ?? '')) return { value: Number(words[at]), used: 1 };
  const first = tens(at);
  const hundredAt = words[at] === 'yuz' ? at : first && first.value < 10 && words[at + first.used] === 'yuz' ? at + first.used : -1;
  if (hundredAt === -1) return first;
  const hundreds = hundredAt === at ? 100 : (first?.value ?? 1) * 100;
  const rest = tens(hundredAt + 1);
  return { value: hundreds + (rest?.value ?? 0), used: hundredAt + 1 - at + (rest?.used ?? 0) };
}

/** An amount at `words[at]`: «2.5», «besh», «yarim», «bir yarim», each with an optional unit after it. */
function readAmount(words: readonly string[], at: number): { amount: SpokenAmount; used: number } | null {
  const word = words[at] ?? '';
  const decimal = /^\d{1,5}\.\d{1,3}$/.test(word) ? { value: Number(word), used: 1 } : null;
  const number = decimal ?? readWhole(words, at) ?? (word === 'yarim' ? { value: 0.5, used: 1 } : null);
  if (!number) return null;
  const half = Number.isInteger(number.value) && words[at + number.used] === 'yarim';
  const value = half ? number.value + 0.5 : number.value;
  const used = number.used + (half ? 1 : 0);
  const unit = UNITS[words[at + used] ?? ''] ?? null;
  return { amount: { milli: Math.round(value * 1000), unit }, used: used + (unit ? 1 : 0) };
}

/** The amount in a product's unit (thousandths), or null when none was said or the unit said does not fit it:
 * grams of a product kept in kilos are converted, «5 kilo» of eggs counted in pieces is not a number to keep. */
export function qtyMilliFor(said: SpokenAmount | null, unit: string): number | null {
  if (!said) return null;
  const target = unitKey(unit);
  if (said.unit === null || said.unit === target) return said.milli;
  if (said.unit === 'g' && target === 'kg') return Math.round(said.milli / 1000) || null;
  if (said.unit === 'kg' && target === 'g') return said.milli * 1000;
  return null;
}

/** A list name's endings a cook leaves off: «goʻshti» → goʻsht, «yogʻi» → yogʻ, «ziravorlar» → ziravor. */
const stem = (word: string) =>
  word.length > 5 && word.endsWith('lar')
    ? word.slice(0, -3)
    : word.length > 4 && /[^aeiou]i$/.test(word)
      ? word.slice(0, -1)
      : word;

/** Below a full name: the head word alone («goʻsht» for «Mol goʻshti») — enough when one product has it, a question
 * when two do (ASK_FLOOR ≤ 0.88), and never level with a product named just that word (1 − 0.88 > SURE_GAP). */
const HEAD_WEIGHT = 0.88;

type Variant = { words: string[]; weight: number };
function variantsOf(product: Product): Variant[] {
  const words = normalize(product.name).split(' ').filter((w) => w !== '' && !/^\d/.test(w));
  if (words.length === 0) return [];
  const stemmed = words.map(stem);
  const head = stemmed[stemmed.length - 1] as string;
  return [{ words, weight: 1 }, { words: stemmed, weight: 1 }, ...(words.length > 1 ? [{ words: [head], weight: HEAD_WEIGHT }] : [])];
}

export function parseProducts(text: string, products: readonly Product[]): ProductLine[] {
  const list = products.map((product) => ({ product, variants: variantsOf(product) }));
  const vocabulary = [...new Set(list.flatMap((p) => p.variants.flatMap((v) => [...v.words, v.words.join('')])))];
  const tokensOf = (words: string[]): Token<SpokenAmount>[] => {
    const tokens: Token<SpokenAmount>[] = [];
    for (let i = 0; i < words.length; i += 1) {
      const amount = readAmount(words, i);
      if (amount) {
        tokens.push({ kind: 'num', value: amount.amount });
        i += amount.used - 1;
        continue;
      }
      const word = words[i] as string;
      // A unit with no number before it, filler, and words near no product word are not a product.
      if (word in UNITS || FILLER.has(word)) continue;
      if (nearMenu(word, words[i - 1], words[i + 1], vocabulary)) tokens.push({ kind: 'word', word });
    }
    return tokens;
  };
  return chunksOf(text)
    .flatMap((chunk) => segmentsOf(tokensOf(chunk)))
    .flatMap((segment): ProductLine[] => {
      const ranked = list
        .map(({ product, variants }) => ({ product, score: Math.max(0, ...variants.map((v) => v.weight * similarity(segment.words, v.words))) }))
        .sort((a, b) => b.score - a.score);
      const best = ranked[0];
      if (best === undefined || best.score < SURE_FLOOR) return [];
      const tied = ranked.filter((r) => best.score - r.score < SURE_GAP);
      const sure = tied.length === 1;
      if (!sure && best.score < ASK_FLOOR) return [];
      return [{ heard: segment.words.join(' '), said: segment.qty, product: best.product, sure, candidates: tied.slice(0, 3).map((r) => r.product) }];
    });
}

/** Words that take back what was said: a count with one of them is not one number («yuz, yoʻq, ellik»). */
const CORRECTIONS = new Set(['yoq', 'net', 'emas']);
/** Words that may stand around a spoken count: «120 porsiya chiqdi», «qirqta». */
const COUNT_WORDS = new Set([...FILLER, 'chiqdi', 'chiqqan', 'bor', 'jami', 'hammasi']);

/** «Necha porsiya chiqdi?» said: exactly one whole number from 1 up, nothing else that means something; else null. */
export function parseSpokenCount(text: string): number | null {
  const all = normalize(text).split(' ');
  if (all.some((w) => CORRECTIONS.has(w))) return null;
  const words = all.filter((w) => w !== '' && !COUNT_WORDS.has(w));
  const number = readWhole(words, 0);
  return number && number.used === words.length && number.value >= 1 ? number.value : null;
}

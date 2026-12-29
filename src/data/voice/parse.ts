import type { MenuItem } from '../contract';
import { normalize } from './normalize';
import { readNumber } from './numbers';

/**
 * Voice order → menu lines, deterministically (no model): «ikkita osh, uchta somsa» → Osh ×2, Jizzax somsa ×3.
 * Only what is clearly a dish comes back (owner 2026-12-10: «faqat aniq bilgan narsasini chiqarsin»): words not close
 * to any menu word («xoʻp», «rahmat», «aka», «koʻk choy» on a menu without tea) are dropped before counting, and a
 * weak fit is dropped, not offered. The one question left: a full dish name two dishes share («shorva») → `sure: false`.
 */

export type VoiceLine = {
  /** The words this line came from, shown when two dishes fit equally. */
  heard: string;
  qty: number;
  item: MenuItem | null;
  portionId: string | null;
  /** false = two or more dishes fit equally well: the waiter picks from `candidates`. */
  sure: boolean;
  /** The dishes that fit equally well (the chosen one first; just it when `sure`). */
  candidates: MenuItem[];
};

/** Words that carry no dish: politeness, «porsiya», «stol», and the waiter's yes/thanks/that's all (never a dish, even
 * when close to one: «mana» ~ «manti»). Any other word far from the menu is dropped too (`nearMenu`). */
export const FILLER = new Set([
  'ta', 'dona', 'porsiya', 'porsiyasi', 'porsiyadan', 'portsiya', 'portsii', 'portsiy', 'portsiyu', 'shtuk', 'shtuki',
  'shtuka', 'iltimos', 'pozhaluysta', 'menga', 'bizga', 'bering', 'beringlar', 'bersangiz', 'olib', 'keling',
  'kelinglar', 'kerak', 'uchun', 'dlya', 'mne', 'nam', 'dayte', 'prinesite', 'zakaz', 'buyurtma',
  'xop', 'hop', 'ha', 'xa', 'mayli', 'boldi', 'mana', 'a', 'yoq', 'rahmat', 'raxmat', 'hammasi', 'shu',
  'da', 'xorosho', 'horosho', 'vsyo', 'vse', 'spasibo', 'net',
]);
/** Words that end one dish and start the next. */
export const SEPARATORS = new Set(['va', 'ham', 'yana', 'keyin', 'bilan', 'i', 'eshe', 'esche', 'eshyo', 'plyus']);
/** Portion size words: kept apart from the dish name and used to pick the portion. */
const HINTS = new Set(['katta', 'kichik', 'yarim', 'ortacha', 'bolshoy', 'bolshaya', 'malenkiy', 'malenkaya']);
/** Russian words for dishes whose menu name is Uzbek only (Namuna has no Russian names): «два плова» → osh.
 * «самца» is what tinyasr's Russian model really hears for «самсы». */
const RUSSIAN: Record<string, string> = {
  plov: 'osh', plova: 'osh', plovy: 'osh', samsa: 'somsa', samsy: 'somsa', samsu: 'somsa', samtsa: 'somsa',
  samtsy: 'somsa', shashlyk: 'shashlik', shashlyka: 'shashlik', shashlykov: 'shashlik', lagman: 'lagmon', lagmana: 'lagmon', shurpa: 'shorva', shurpy: 'shorva',
  shurpu: 'shorva', manty: 'manti', kazan: 'qozon', kebab: 'kabob', kebaba: 'kabob', chay: 'choy', chaya: 'choy',
  lepeshka: 'non', lepeshki: 'non', lepeshku: 'non', salata: 'salat', salaty: 'salat',
};
/** Consonants the engine swaps for their voiced twin («kuska» came back as «kuzga» and «kuzka», owner's phone
 * 2026-12-29), one letter for one letter, so an ending keeps its place. */
const SOUND: Record<string, string> = { z: 's', g: 'k', q: 'k', d: 't', b: 'p', v: 'f', x: 'h' };
/** Shorter words sound like too many others («qiz» ~ kis): there only q and k are one («koʻy» → qoʻy). */
const SOUND_MIN = 4;
const soundOf = (word: string, short: boolean) => Array.from(word, (ch) => (short && ch !== 'q' ? ch : (SOUND[ch] ?? ch))).join('');

/** The menu's word for one that only sounds like it («kuzga» → kuska); the word itself when none or several do. */
function menuWordFor(word: string, vocabulary: readonly string[]): string {
  if (vocabulary.includes(word)) return word;
  const alike = vocabulary.filter((v) => {
    if (word.length !== v.length && !(v.length >= SOUND_MIN && ENDINGS.includes(word.slice(v.length)))) return false;
    const short = v.length < SOUND_MIN;
    return soundOf(word.slice(0, v.length), short) === soundOf(v, short);
  });
  return alike.length === 1 ? alike[0] : word;
}

const isTableWord = (w: string) => /^stol(ga|da|ning|ni)?$/.test(w) || /^(stolik|stola|stolu)$/.test(w);
const isOrdinal = (w: string) => /^[a-z]+inchi$/.test(w) || /^[a-z]+nchi$/.test(w);

export type Segment<Q = number> = { qty: Q | null; words: string[]; hints: string[] };

/** «zakaz osh» is a dish here: «zakaz» is only filler when it is not part of a menu name. */
const MENU_WORDS_KEPT = new Set(['zakaz']);

export function chunksOf(text: string): string[][] {
  // Decimal commas/points stay inside a number; every other comma, point or line break ends a chunk.
  const protectedText = text.replace(/(\d)[,.](\d)/g, '$1#$2');
  return protectedText
    .split(/[,.;!?\n]+/)
    .map((part) => normalize(part.replace(/#/g, '.')))
    .filter((part) => part !== '')
    .flatMap((part) => {
      const chunks: string[][] = [[]];
      for (const word of part.split(' ')) {
        if (SEPARATORS.has(word)) chunks.push([]);
        else chunks[chunks.length - 1].push(word);
      }
      return chunks.filter((c) => c.length > 0);
    });
}

export type Token<Q = number> = { kind: 'num'; value: Q } | { kind: 'word'; word: string } | { kind: 'hint'; word: string };

function tokensOf(words: string[], menuWords: ReadonlySet<string>, vocabulary: readonly string[]): Token[] {
  const tokens: Token[] = [];
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    if (isTableWord(word)) {
      // «3-stolga», «uchinchi stolga», «stol 3»: the table is not a dish and not a count.
      const last = tokens[tokens.length - 1];
      if (last && last.kind === 'num') tokens.pop();
      // «stol uch» / «stol 3» names the table; «stolga ikkita osh» — a count with «-ta» belongs to the dish.
      const following = words[i + 1] ?? '';
      const next = readNumber(words, i + 1);
      if (next && !/(ta|tadan|tasi)$/.test(following)) i += next.used;
      continue;
    }
    if (isOrdinal(word)) continue;
    // «Zakaz: ikkita osh» — the word that opens the order is not the dish «Zakaz osh».
    if ((word === 'zakaz' || word === 'buyurtma') && readNumber(words, i + 1)) continue;
    const number = readNumber(words, i);
    if (number) {
      tokens.push({ kind: 'num', value: number.value });
      i += number.used - 1;
      continue;
    }
    if (HINTS.has(word)) tokens.push({ kind: 'hint', word });
    else if (!FILLER.has(word) || (MENU_WORDS_KEPT.has(word) && menuWords.has(word))) {
      const spoken = menuWordFor(RUSSIAN[word] ?? word, vocabulary);
      // A word near no menu word is chatter («aka», «tez», «qani»): if kept, it would take the count or sink the dish.
      if (nearMenu(spoken, words[i - 1], words[i + 1], vocabulary)) tokens.push({ kind: 'word', word: spoken });
    }
  }
  return tokens;
}

/** Count before the name («ikkita osh uchta somsa») or after it («osh ikkita, somsa uchta»). */
export function segmentsOf<Q>(tokens: Token<Q>[]): Segment<Q>[] {
  const numberFirst = tokens[0]?.kind === 'num';
  const done: Segment<Q>[] = [];
  let current: Segment<Q> = { qty: null, words: [], hints: [] };
  const close = () => {
    if (current.words.length > 0) done.push(current);
    current = { qty: null, words: [], hints: [] };
  };
  for (const token of tokens) {
    if (token.kind === 'hint') current.hints.push(token.word);
    else if (token.kind === 'word') {
      if (!numberFirst && current.qty !== null) close();
      current.words.push(token.word);
    } else if (numberFirst) {
      if (current.words.length > 0 || current.qty !== null) close();
      current.qty = token.value;
    } else {
      current.qty = token.value;
      close();
    }
  }
  close();
  return done;
}

function levenshtein(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      row.push(Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    }
    previous = row;
  }
  return previous[b.length];
}

/** Uzbek case/plural endings on a spoken dish name: oshdan, somsani, mantilar, choyga. */
const ENDINGS = ['dan', 'ni', 'ga', 'lar', 'larni', 'larga', 'lardan', 'ning', 'si', 'sidan', 'ini', 'idan', 'i'];

/** The live text is read again at every new word, against the same menu: pairs compared once are kept. */
const compared = new Map<string, number>();
const COMPARED_MAX = 20_000;

export function wordSimilarity(spoken: string, menu: string): number {
  if (spoken === menu) return 1;
  const pair = `${spoken} ${menu}`;
  const known = compared.get(pair);
  if (known !== undefined) return known;
  if (compared.size >= COMPARED_MAX) compared.clear();
  const value = compareWords(spoken, menu);
  compared.set(pair, value);
  return value;
}

function compareWords(spoken: string, menu: string): number {
  if (menu.length >= 3 && spoken.startsWith(menu) && ENDINGS.includes(spoken.slice(menu.length))) return 0.92;
  const sim = 1 - levenshtein(spoken, menu) / Math.max(spoken.length, menu.length);
  // Below half the letters right it is a different word: count it as not said at all.
  return sim < 0.5 ? 0 : sim;
}

const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;

/** A word counts as said about the menu from this close: one wrong letter only in a word of 6+ letters
 * («olive» → olivye, «tsezar» → sezar), never in a short one («qani» ≠ qazi, «sovuq» ≠ tovuq). */
const NEAR_WORD = 0.82;
const closest = (word: string, vocabulary: readonly string[]) => Math.max(0, ...vocabulary.map((v) => wordSimilarity(word, v)));
/** Near a menu word, or half of one the STT split («gosht say» → goʻshtsay). */
export function nearMenu(word: string, before: string | undefined, after: string | undefined, vocabulary: readonly string[]): boolean {
  if (closest(word, vocabulary) >= NEAR_WORD) return true;
  const joined = [before ? (RUSSIAN[before] ?? before) + word : '', after ? word + (RUSSIAN[after] ?? after) : ''];
  return joined.some((j) => j !== '' && closest(j, vocabulary) >= NEAR_WORD);
}

/** 0..1: how well the spoken words name this menu variant (all of the name said, nothing else said). */
export function similarity(spoken: string[], variant: string[]): number {
  const coverage = mean(variant.map((v) => Math.max(...spoken.map((s) => wordSimilarity(s, v)))));
  const precision = mean(spoken.map((s) => Math.max(...variant.map((v) => wordSimilarity(s, v)))));
  const byWords = 0.5 * coverage + 0.5 * precision;
  // STT joins or splits words («beshbarmoq» / «besh barmoq»): compare the letters without spaces too.
  // Letters only, no ending/prefix bonus: «shorvamol» must not count as «shorva» said in full.
  const spokenJoined = spoken.join('');
  const variantJoined = variant.join('');
  // Letters missing or too many already cost this much: no need to compare them one by one (most of the menu).
  const longest = Math.max(spokenJoined.length, variantJoined.length);
  if (0.95 * (1 - Math.abs(spokenJoined.length - variantJoined.length) / longest) <= byWords) return byWords;
  const joined = 0.95 * Math.max(0, 1 - levenshtein(spokenJoined, variantJoined) / longest);
  return Math.max(byWords, joined);
}

type Variant = { words: string[]; weight: number };

/** The ways a dish can be said: full name, without the bracket note, each «/»- or «,»-part, the bracket note alone. */
function variantsOf(item: MenuItem): Variant[] {
  const names = [item.name_uz, item.name_ru].filter((n) => n.trim() !== '');
  const variants: Variant[] = [];
  const add = (text: string, weight: number) => {
    const words = normalize(text).split(' ').filter((w) => w !== '' && !/^\d/.test(w));
    if (words.length > 0) variants.push({ words, weight });
  };
  for (const name of names) {
    add(name, 1);
    const bare = name.replace(/\([^)]*\)/g, ' ');
    add(bare, 1);
    // «Chakki / suzma»: either word is the dish. «Uygʻur, qovirma lagʻmon»: a part alone is a shorter way to say it.
    for (const part of bare.split('/')) add(part, 1);
    for (const part of bare.split(',')) add(part, 0.9);
    // «Oshga qoʻshimcha: qazi» said as «qazi» is more likely the cold starter «Qazi».
    for (const part of bare.split(':')) add(part, 0.85);
    for (const note of name.match(/\(([^)]*)\)/g) ?? []) {
      for (const part of note.slice(1, -1).split(/[/,]/)) {
        add(part, 0.8);
        // «kfc tovuq» is all of «KFC (tovuq, suyaksiz)» that anyone says: one dish, not KFC and Tovuq.
        add(`${bare} ${part}`, 1);
      }
    }
  }
  return variants;
}

const orderable = (item: MenuItem) => item.portions.length > 0 && (item.active || item.stopped === true);

function pickPortion(item: MenuItem, hints: string[]): string | null {
  const wanted = hints.some((h) => ['katta', 'bolshoy', 'bolshaya'].includes(h))
    ? ['katta', '1.0', '1 kg']
    : hints.some((h) => ['kichik', 'yarim', 'malenkiy', 'malenkaya'].includes(h))
      ? ['kichik', 'yarim', '0.5', '0.6']
      : [];
  const found = item.portions.find((p) => wanted.some((w) => normalize(p.label).includes(w)));
  return (found ?? item.portions[0])?.id ?? null;
}

export const SURE_GAP = 0.1;
/** A dish is taken from this fit up, when no other dish is within SURE_GAP («somsa» → Jizzax somsa, 0.75). */
export const SURE_FLOOR = 0.7;
/** Dishes that tie are offered only for a full name they share («shorva» → mol / qoʻy, 1.0); a vague word that ties
 * («salat», «kabob», bare «qoʻy» / «mol», 0.75–0.8) is dropped: the waiter adds it by tap. */
export const ASK_FLOOR = 0.85;

type MenuEntry = { item: MenuItem; variants: Variant[] };
/** The dishes some words name: the best fit, and every dish that ties with it (just the best one = sure). */
type Match = { words: string[]; score: number; tied: MenuItem[] };

function matchOf(words: string[], menu: readonly MenuEntry[]): Match | null {
  const ranked = menu
    .map(({ item, variants }) => ({ item, score: Math.max(...variants.map((v) => v.weight * similarity(words, v.words))) }))
    .sort((a, b) => b.score - a.score);
  const best = ranked[0];
  if (best === undefined || best.score < SURE_FLOOR) return null;
  const tied = ranked.filter((r) => best.score - r.score < SURE_GAP).map((r) => r.item);
  return tied.length > 1 && best.score < ASK_FLOOR ? null : { words, score: best.score, tied };
}

type Cut = { dishes: Match[]; worst: number };

/**
 * The words cut into dish names said one after another without counts («kuska mol kuska qoʻy»), each part clearly one
 * dish: the cut whose weakest part fits best, and of equal ones the one with fewer dishes. Null when no cut is clear.
 */
function cutIntoDishes(words: string[], menu: readonly MenuEntry[]): Cut | null {
  const longestName = Math.max(1, ...menu.flatMap((m) => m.variants.map((v) => v.words.length)));
  // From the end back: `tails[i]` is the best cut of the words from i on.
  const tails = words.reduceRight<(Cut | null)[]>(
    (after, _, at) => {
      const lengths = Array.from({ length: Math.min(longestName, words.length - at) }, (__, i) => i + 1);
      const best = lengths.reduce<Cut | null>((found, n) => {
        const tail = after[n - 1];
        const first = tail === null ? null : matchOf(words.slice(at, at + n), menu);
        if (tail === null || first === null || first.tied.length > 1 || first.score < ASK_FLOOR) return found;
        const cut = { dishes: [first, ...tail.dishes], worst: Math.min(first.score, tail.worst) };
        const better = found === null || cut.worst > found.worst || (cut.worst === found.worst && cut.dishes.length < found.dishes.length);
        return better ? cut : found;
      }, null);
      return [best, ...after];
    },
    [{ dishes: [], worst: 1 }],
  );
  return tails[0];
}

/** One dish, or several said in a row where that fits the words better than any one dish does. */
function dishesOf(words: string[], menu: readonly MenuEntry[]): Match[] {
  const whole = matchOf(words, menu);
  // Said in full and nothing else said: there is nothing to cut.
  if (whole !== null && whole.tied.length === 1 && whole.score === 1) return [whole];
  const cut = words.length > 1 ? cutIntoDishes(words, menu) : null;
  if (cut !== null && cut.worst > (whole?.score ?? 0)) return cut.dishes;
  return whole === null ? [] : [whole];
}

export function parseOrder(text: string, items: readonly MenuItem[]): VoiceLine[] {
  const menu = items.filter(orderable).map((item) => ({ item, variants: variantsOf(item) }));
  const menuWords = new Set(menu.flatMap((m) => m.variants.flatMap((v) => v.words)));
  // Menu words, and whole names written together («jizzaxsomsa» the STT joined).
  const vocabulary = [...new Set([...menuWords, ...menu.flatMap((m) => m.variants.map((v) => v.words.join('')))])];
  return chunksOf(text).flatMap((chunk) => {
    const tokens = tokensOf(chunk, menuWords, vocabulary);
    const countFirst = tokens[0]?.kind === 'num';
    return segmentsOf(tokens).flatMap((segment) => {
      const dishes = dishesOf(segment.words, menu);
      // One count among several dishes is the one it was said next to: «ikkita osh manti», «osh manti ikkita».
      const counted = countFirst ? 0 : dishes.length - 1;
      return dishes.map(
        ({ words, tied }, index): VoiceLine => ({
          heard: words.join(' '),
          qty: index === counted ? Math.min(99, Math.max(1, segment.qty ?? 1)) : 1,
          item: tied[0],
          portionId: pickPortion(tied[0], segment.hints),
          sure: tied.length === 1,
          candidates: tied.slice(0, 3),
        }),
      );
    });
  });
}

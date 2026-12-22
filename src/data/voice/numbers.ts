/** Spoken quantities, after `normalize()`: Uzbek (bitta, ikkita, uchtadan, oʻn ikki) and Russian (два, три) words, digits. */

const UNITS: Record<string, number> = {
  bir: 1, bitta: 1, ikki: 2, uch: 3, tort: 4, besh: 5, olti: 6, yetti: 7, sakkiz: 8, toqqiz: 9,
  odin: 1, odna: 1, odnu: 1, odno: 1, dva: 2, dve: 2, tri: 3, chetyre: 4, pyat: 5, shest: 6, sem: 7, vosem: 8,
  devyat: 9,
};

const TENS: Record<string, number> = {
  on: 10, yigirma: 20, ottiz: 30, qirq: 40, ellik: 50, desyat: 10, dvadtsat: 20,
};

/** Endings a count takes in speech: ikki-ta, ikki-ta-dan, bitta-dan, ikki-ta-si. */
const SUFFIXES = ['tadan', 'tasi', 'dan', 'ta'];

export type NumberWord = { value: number; kind: 'unit' | 'tens' };

function lookup(word: string): NumberWord | null {
  if (word in UNITS) return { value: UNITS[word], kind: 'unit' };
  if (word in TENS) return { value: TENS[word], kind: 'tens' };
  return null;
}

/** The count a single word stands for, or null when it is not a number. */
export function numberWord(word: string): NumberWord | null {
  const digits = /^(\d{1,3})(ta|tadan|dan|x)?$/.exec(word);
  if (digits) return { value: Number(digits[1]), kind: 'unit' };
  const direct = lookup(word);
  if (direct) return direct;
  for (const suffix of SUFFIXES) {
    if (word.length > suffix.length + 1 && word.endsWith(suffix)) {
      const base = lookup(word.slice(0, -suffix.length));
      if (base) return base;
    }
  }
  return null;
}

/**
 * Reads the count that starts at `words[at]`: one word, or tens + unit («oʻn ikki» = 12).
 * Returns the value and how many words it used; null when `words[at]` is not a number.
 */
export function readNumber(words: readonly string[], at: number): { value: number; used: number } | null {
  const first = numberWord(words[at] ?? '');
  if (!first) return null;
  if (first.kind === 'tens') {
    const next = numberWord(words[at + 1] ?? '');
    if (next && next.kind === 'unit' && next.value < 10) return { value: first.value + next.value, used: 2 };
  }
  return { value: first.value, used: 1 };
}

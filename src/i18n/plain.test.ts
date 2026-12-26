import { ru, uz, type Key } from './dictionary';
import { plainRu, plainUz } from './plain';
import texts from './push-texts.json';

import { translate } from '.';

/**
 * Plain mode's words (Sinov 2026-12-26). They stand in for the dictionary's, so a key left out of one language, a
 * lost «{n}» or a re-worded push text would show only on that restaurant's phones, where nobody of us looks.
 */
const LANGS = [
  { lang: 'uz' as const, plain: plainUz, base: uz },
  { lang: 'ru' as const, plain: plainRu, base: ru },
];
const holes = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

it('changes the same keys in both languages', () => {
  expect(Object.keys(plainRu).sort()).toEqual(Object.keys(plainUz).sort());
});

it.each(LANGS)('$lang: asks for nothing the usual text is not given (a «{name}» would show as is)', ({ plain, base }) => {
  for (const [key, text] of Object.entries(plain)) expect({ key, extra: holes(text).filter((h) => !holes(base[key as Key]).includes(h)) }).toEqual({ key, extra: [] });
});

it('keeps every text the kassa also pushes, or one event would read two ways on one phone', () => {
  const pushed = [...Object.keys(texts.titles), ...Object.keys(texts.bodies)];
  expect(Object.keys(plainUz).filter((key) => pushed.includes(key))).toEqual([]);
});

it.each(LANGS)('$lang: speaks no internal word and never says a kitchen gets the order', ({ plain }) => {
  const banned = /kassa|касс|gif|signal|сигнал|rejim|режим|stansiya|станци|oshxona|кухн|server|сервер/i;
  expect(Object.entries(plain).filter(([, text]) => banned.test(text))).toEqual([]);
});

it('is used only when asked for: another restaurant reads its own words', () => {
  expect(translate('uz', 'cart.send', { sum: '40 000 soʻm' })).toBe('Oshxonaga yuborish · 40 000 soʻm');
  expect(translate('uz', 'cart.send', { sum: '40 000 soʻm' }, true)).toBe('Buyurtmani saqlash · 40 000 soʻm');
  expect(translate('uz', 'waiter.free', {}, true)).toBe(uz['waiter.free']);
});

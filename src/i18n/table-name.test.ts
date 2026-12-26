import { act, renderHook } from '@testing-library/react-native';

import { ru, uz, type Key } from './dictionary';
import { plainRu, plainUz } from './plain';
import { saysTable } from './table-name';

import { I18nProvider, translate, useT } from '.';

/**
 * One table, one look (PM 2026-12-26): a waiter saw «Stol 7» in the list and «7-stol» on the page it opened. A restaurant
 * whose tables are bare numbers (Namuna) must keep its «7-stol».
 */
const TEXTS = [
  { lang: 'uz' as const, own: uz, plain: plainUz as Partial<Record<Key, string>> },
  { lang: 'ru' as const, own: ru, plain: plainRu as Partial<Record<Key, string>> },
].flatMap(({ lang, own, plain }) =>
  (Object.keys(own) as Key[]).flatMap((key) =>
    [false, true].filter((p) => (p ? (plain[key] ?? '') : own[key]).includes('{table}')).map((p) => ({ lang, key, plain: p })),
  ),
);

it.each(TEXTS)('$lang $key (plain: $plain) keeps the name from the list and says «stol» once', ({ lang, key, plain }) => {
  for (const table of ['Stol 7', 'Stol 106-107', 'Stol raqamsiz 1-kamera']) {
    const text = translate(lang, key, { table }, plain);
    expect(text).toContain(table);
    // No second word glued to it: «Стол Stol 7», «Stol 7-stol», «Stol 7-stolga».
    expect(text.replace(table, '·')).not.toMatch(/(стол|stol):? ·|·-?stol/i);
  }
});

it('leaves a restaurant with bare names as it was', () => {
  expect(translate('uz', 'order.title', { table: '7' })).toBe('7-stol');
  expect(translate('uz', 'waiter.openTitle', { table: '7' })).toBe('7-stolni ochish');
  expect(translate('ru', 'bron.pickTableHint', { table: '7' })).toMatch(/^На столе 7 открыт счёт/);
  expect(translate('uz', 'otkaz.table', { table: '7' })).toBe('Stol: 7');
});

it.each([
  ['Stol 7', true],
  ['stol 7', true],
  ['Стол 7', true],
  ['VIP stol', true],
  ['7', false],
  ['A2', false],
  ['Stolovaya', false],
  ['Stolcha 3', false],
])('«%s» brings the word itself: %s', (name, says) => {
  expect(saysTable(name)).toBe(says);
});

it('never lets a line break inside a sum (at a large text size «300 000 soʻm» was cut in two)', async () => {
  const { result } = await renderHook(() => useT(), { wrapper: I18nProvider });
  expect(result.current.sum(1234500)).toBe('1\u00A0234\u00A0500\u00A0soʻm');
  await act(async () => result.current.setLocale('ru'));
  expect(result.current.sum(300000)).toBe('300\u00A0000\u00A0сум');
});

import texts from './push-texts.json';

import { translate } from '.';

/**
 * The kassa writes the pushes, this app writes the same alerts in words of its own. `push-texts.json` is the agreement:
 * the same file is `contract/push-texts.json` in aethera-pos, and its tests check the pushes against it. A text changed
 * here fails here: change it in both files and in `crates/core/src/push.rs`, or one event reads two ways on one phone.
 */
type Lang = 'uz' | 'ru';
const LANGS: readonly Lang[] = ['uz', 'ru'];
type TitleKey = keyof typeof texts.titles;
type BodyKey = keyof typeof texts.bodies;

const titles = LANGS.flatMap((lang) =>
  (Object.keys(texts.titles) as TitleKey[]).flatMap((key) => Object.entries(texts.titles[key][lang]).map(([table, text]) => ({ lang, key, table, text }))),
);

it.each(titles)('$lang $key «$table» → «$text»', ({ lang, key, table, text }) => {
  expect(translate(lang, key, { table })).toBe(text);
});

it.each(LANGS.flatMap((lang) => (Object.keys(texts.bodies) as BodyKey[]).map((key) => ({ lang, key }))))('$lang $key', ({ lang, key }) => {
  expect(translate(lang, key)).toBe(texts.bodies[key][lang]);
});

it('covers a table named with the word, a bare number, a joined table and a name', () => {
  expect(Object.keys(texts.titles['ready.title'].uz)).toEqual(['29', 'Stol 29', 'Stol 106-107', 'Stol raqamsiz 1-kamera', 'VIP']);
});

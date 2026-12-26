import type { Key } from './dictionary';

/**
 * One table, one look (PM 2026-12-26): a table whose own name says «stol» («Stol 7», «Stol raqamsiz 1-kamera»;
 * Sinov) is written in every text exactly as in the list of tables. A bare name («29»; Namuna) gets the word from
 * the text, as always. The kassa's pushes follow the same rule (`says_table` in its push.rs, `push-texts.json`).
 */
export const saysTable = (name: string): boolean => /(^|[\s-])(stol|стол)(?=$|[\s-])/i.test(name);

/** The text's own «stol» around the name: «{table}-stol», «Стол {table}», «Stol: {table}». */
const TABLE_WORDS = /\{table\}-stol(?![a-z])|(?:stol|стол):? \{table\}/gi;

/** Texts where the word carries an ending («-stolga») or stands inside a sentence: written anew for a full name. */
const NAMED: Record<'uz' | 'ru', Partial<Record<Key, string>>> = {
  uz: {
    'waiter.openTitle': '{table}',
    'control.seatedTitle': '{table}: mehmon oʻtirdi',
    'bron.pickTableHint': '{table}: hisob ochiq. Boʻsh stolni tanlang: bron oʻsha stolga koʻchadi.',
  },
  ru: {
    'waiter.openTitle': '{table}',
    'bron.pickTableHint': '{table}: открыт счёт. Выберите свободный стол: бронь перейдёт туда.',
  },
};

/** The text for a table that brings the word «stol» in its own name. */
export const forNamedTable = (locale: 'uz' | 'ru', key: Key, template: string): string =>
  NAMED[locale][key] ?? template.replace(TABLE_WORDS, '{table}');

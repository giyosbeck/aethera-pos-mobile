import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { usePlain } from '@/theme/plain';

import { ru, uz, type Key } from './dictionary';
import { plainRu, plainUz } from './plain';
import { forNamedTable, saysTable } from './table-name';

export type Locale = 'uz' | 'ru';
export type { Key } from './dictionary';

const DICTIONARIES: Record<Locale, Record<Key, string>> = { uz, ru };
/** Plain mode's own words (`theme/plain.tsx`); a key that is not there keeps the dictionary's. */
const PLAIN: Record<Locale, Partial<Record<Key, string>>> = { uz: plainUz, ru: plainRu };
const KEY = 'aethera-pos.locale';

/**
 * Fills `{name}` placeholders; a missing value leaves the placeholder visible instead of printing "undefined". A table
 * named «Stol 05-1» reads exactly so in every text, never «05-1-stol» or «Stol 05-1-stol» (`table-name.ts`).
 */
export function translate(locale: Locale, key: Key, params: Record<string, string | number> = {}, plain = false): string {
  const own = (plain ? PLAIN[locale][key] : undefined) ?? DICTIONARIES[locale][key];
  const template = params.table !== undefined && saysTable(String(params.table)) ? forNamedTable(locale, key, own) : own;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = params[name];
    return value === undefined ? whole : String(value);
  });
}

/** A role's name; a role newer than this app (the kassa may add one) shows as the kassa sends it, never crashes. */
export function roleLabel(t: (key: Key) => string, role: string): string {
  const key = `role.${role}`;
  return key in uz ? t(key as Key) : role;
}

/** A person's label: the cloud role when there is one («Super admin», «Biznes egasi»), else the kassa role. */
export function personRole(t: (key: Key) => string, person: { role: string; cloud_role?: string | null }): string {
  return roleLabel(t, person.cloud_role ?? person.role);
}

/** A payment method's name (cash, card, click, payme); a newer one as the kassa sends it. */
export function methodLabel(t: (key: Key) => string, method: string): string {
  const key = `method.${method}`;
  return key in uz ? t(key as Key) : method;
}

/** A space where a line never breaks: at a large text size «300 000 soʻm» was cut in two. */
const NBSP = '\u00A0';

/** "45 000" — thin groups of three, like the kassa receipt. */
export const groupDigits = (amount: number) => Math.round(amount).toString().replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);

type I18n = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: Key, params?: Record<string, string | number>) => string;
  sum: (amount: number) => string;
  /** A menu/order item's name in the current language. */
  nameOf: (item: { name_uz: string; name_ru: string }) => string;
};

const I18nContext = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>('uz');
  const plain = usePlain();

  useEffect(() => {
    SecureStore.getItemAsync(KEY)
      .then((value) => value === 'ru' && setLocaleState('ru'))
      .catch(() => undefined);
  }, []);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    SecureStore.setItemAsync(KEY, next).catch(() => undefined);
  }, []);

  const value = useMemo<I18n>(
    () => ({
      locale,
      setLocale,
      t: (key, params) => translate(locale, key, params, plain),
      sum: (amount) => translate(locale, 'common.sum', { amount: groupDigits(amount) }).replace(' ', NBSP),
      nameOf: (item) => (locale === 'ru' && item.name_ru ? item.name_ru : item.name_uz),
    }),
    [locale, setLocale, plain],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useT(): I18n {
  const value = useContext(I18nContext);
  if (!value) throw new Error('useT outside I18nProvider');
  return value;
}

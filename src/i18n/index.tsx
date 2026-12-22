import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { ru, uz, type Key } from './dictionary';

export type Locale = 'uz' | 'ru';
export type { Key } from './dictionary';

const DICTIONARIES: Record<Locale, Record<Key, string>> = { uz, ru };
const KEY = 'aethera-pos.locale';

/** A kassa that names its tables «Stol 05-1» (Sinov): the word is dropped where the text says «stol» itself. */
const TABLE_WORD = /^(stol|стол)\s+(?=\S)/i;

/**
 * Fills `{name}` placeholders; a missing value leaves the placeholder visible instead of printing "undefined". Where the
 * text already says «stol»/«стол» around `{table}`, a table named «Stol 05-1» reads «05-1-stol», not «Stol 05-1-stol».
 */
export function translate(locale: Locale, key: Key, params: Record<string, string | number> = {}): string {
  const template = DICTIONARIES[locale][key];
  const saysStol = /stol|стол/i.test(template.replace('{table}', ''));
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = params[name];
    if (value === undefined) return whole;
    return name === 'table' && saysStol ? String(value).replace(TABLE_WORD, '') : String(value);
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

/** "45 000" — thin groups of three, like the kassa receipt. */
export const groupDigits = (amount: number) => Math.round(amount).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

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
      t: (key, params) => translate(locale, key, params),
      sum: (amount) => translate(locale, 'common.sum', { amount: groupDigits(amount) }),
      nameOf: (item) => (locale === 'ru' && item.name_ru ? item.name_ru : item.name_uz),
    }),
    [locale, setLocale],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useT(): I18n {
  const value = useContext(I18nContext);
  if (!value) throw new Error('useT outside I18nProvider');
  return value;
}

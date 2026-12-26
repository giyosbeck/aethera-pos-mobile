import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

const KEY = 'aethera-pos.plain';

/**
 * Plain mode (Sinov 2026-12-26, owner: «programmani uncha tushunmaydi, ofitsiantlar ishlatadi»): a restaurant that
 * switched the kitchen off in the app (kassa setting `features_off`) bought table and waiter control only, so nobody else
 * receives an order and only waiters, managers and the director hold the phone. There the app speaks everyday words
 * (`i18n/plain.ts`), draws bigger text and targets, and leaves out what those three never use. Every other restaurant
 * sees the app exactly as it was.
 */
export const isPlain = (off: ReadonlySet<string>): boolean => off.has('kitchen');

type Plain = { plain: boolean; setPlain: (plain: boolean) => void };

/** Off without a provider, so an atom rendered alone looks as it always did. */
const PlainContext = createContext<Plain>({ plain: false, setPlain: () => undefined });

/**
 * Remembered on the phone like the language: with the kassa unreachable the words must stay the same. Only a real answer
 * of a kassa changes it (`setPlain`), never a failed or a pending one.
 */
export function PlainProvider({ children }: { children: ReactNode }) {
  const [plain, setState] = useState(false);
  const known = useRef(false);

  useEffect(() => {
    SecureStore.getItemAsync(KEY)
      .then((value) => {
        if (!known.current && value === '1') setState(true);
      })
      .catch(() => undefined);
  }, []);

  const setPlain = useCallback((next: boolean) => {
    known.current = true;
    setState(next);
    SecureStore.setItemAsync(KEY, next ? '1' : '0').catch(() => undefined);
  }, []);

  const value = useMemo(() => ({ plain, setPlain }), [plain, setPlain]);
  return <PlainContext.Provider value={value}>{children}</PlainContext.Provider>;
}

export const usePlain = (): boolean => useContext(PlainContext).plain;
export const useSetPlain = (): Plain['setPlain'] => useContext(PlainContext).setPlain;

/**
 * The phone's own large-text setting is followed up to half as big again. Past that the table numbers and buttons no
 * longer fit a phone (iOS goes to three times), and plain text already starts bigger. Elsewhere there is no limit.
 */
export const PLAIN_MAX_FONT_SCALE = 1.5;

/** The least touch target: 44 points, in plain mode the form control's 52. */
export const useTap = () =>
  usePlain()
    ? ({ min: 'min-h-control', high: 'h-control min-w-control', square: 'h-control w-control' } as const)
    : ({ min: 'min-h-tap', high: 'h-tap min-w-tap', square: 'h-tap w-tap' } as const);

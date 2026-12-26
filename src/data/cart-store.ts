import * as Crypto from 'expo-crypto';
import { useCallback, useSyncExternalStore } from 'react';

import { addLine, emptyCart, setQty, type Cart, type CartLine } from './cart';

const newRef = () => Crypto.randomUUID();

/** Carts per order, kept while the app runs: stepping back from the menu does not throw away what was picked. */
let carts: ReadonlyMap<string, Cart> = new Map();
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

function cartOf(orderId: string): Cart {
  const existing = carts.get(orderId);
  if (existing) return existing;
  const created = emptyCart(newRef);
  carts = new Map(carts).set(orderId, created);
  return created;
}

const put = (orderId: string, cart: Cart) => {
  carts = new Map(carts).set(orderId, cart);
  emit();
};

const hasUnsent = () => [...carts.values()].some((cart) => cart.lines.length > 0);

/** Some order has picked dishes that have not gone to the kitchen yet. */
export const useUnsentCart = () => useSyncExternalStore(subscribe, hasUnsent);

const allCarts = () => carts;

/** The orders with picked dishes that were not sent. A bron being picked is not one: its key says «bron» (`bron.ts`). */
export function useUnsentOrders(): string[] {
  const all = useSyncExternalStore(subscribe, allCarts);
  return [...all].filter(([id, cart]) => cart.lines.length > 0 && !id.startsWith('bron')).map(([id]) => id);
}

/** The bill has ended: what was picked for it can never be sent. */
export function dropCart(orderId: string): void {
  carts = new Map([...carts].filter(([id]) => id !== orderId));
  emit();
}

export function useCart(orderId: string) {
  const cart = useSyncExternalStore(subscribe, () => cartOf(orderId));
  return {
    cart,
    add: useCallback((line: Omit<CartLine, 'key'>) => put(orderId, addLine(cartOf(orderId), line, newRef)), [orderId]),
    setQty: useCallback((key: string, qty: number) => put(orderId, setQty(cartOf(orderId), key, qty, newRef)), [orderId]),
    /** After the kitchen accepted the send: a fresh cart with a fresh client_ref. */
    clear: useCallback(() => put(orderId, emptyCart(newRef)), [orderId]),
  };
}

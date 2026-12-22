import type { AddItemsRequest } from './contract';

export type CartLine = {
  key: string;
  menuItemId: string;
  portionId: string;
  nameUz: string;
  nameRu: string;
  label: string;
  price: number;
  qty: number;
  comment: string;
};

/**
 * The waiter's unsent lines for one order. `ref` is the `client_ref` the send uses: it stays the same while the cart
 * stays the same, so a double tap or a retry after a lost answer never reaches the kitchen twice; any edit makes a new
 * one (the edited cart is a different send).
 */
export type Cart = { lines: CartLine[]; ref: string };

export type NewRef = () => string;

export const emptyCart = (newRef: NewRef): Cart => ({ lines: [], ref: newRef() });

const lineKey = (portionId: string, comment: string) => `${portionId}|${comment.trim()}`;

/** Same portion with the same comment adds up; a different comment is its own line (the kitchen reads it). */
export function addLine(cart: Cart, line: Omit<CartLine, 'key'>, newRef: NewRef): Cart {
  const key = lineKey(line.portionId, line.comment);
  const existing = cart.lines.find((l) => l.key === key);
  const lines = existing
    ? cart.lines.map((l) => (l.key === key ? { ...l, qty: l.qty + line.qty } : l))
    : [...cart.lines, { ...line, comment: line.comment.trim(), key }];
  return { lines, ref: newRef() };
}

export function setQty(cart: Cart, key: string, qty: number, newRef: NewRef): Cart {
  const lines = qty <= 0 ? cart.lines.filter((l) => l.key !== key) : cart.lines.map((l) => (l.key === key ? { ...l, qty } : l));
  return { lines, ref: newRef() };
}

export const cartCount = (cart: Cart) => cart.lines.reduce((sum, l) => sum + l.qty, 0);
export const cartTotal = (cart: Cart) => cart.lines.reduce((sum, l) => sum + l.qty * l.price, 0);

export const toRequest = (cart: Cart): AddItemsRequest => ({
  client_ref: cart.ref,
  items: cart.lines.map((l) => ({ portion_id: l.portionId, qty: l.qty, comment: l.comment })),
});

import * as SecureStore from 'expo-secure-store';

import type { ServerAddress } from './connect-link';
import type { Order, OrderItem, Staff } from './contract';
import type { RemoteSaved } from './remote';

/** Which screen set this device shows. A waiter is always `waiter`, a cook always `kitchen`; admin/cashier choose. */
export type Mode = 'waiter' | 'kitchen';

/** Everything the app remembers between launches. Kept in SecureStore: the device and staff tokens are credentials. */
export type Saved = {
  server: ServerAddress | null;
  demo: boolean;
  restaurant: string | null;
  deviceToken: string | null;
  staffToken: string | null;
  expiresAt: string | null;
  staff: Staff | null;
  mode: Mode | null;
  /** Kitchen tablet's own stations (device setting, survives sign-out); null = not chosen yet. */
  kitchenStations: string[] | null;
  /** Paired as a menu device (kassa 0.1.17 `kind: "menu"`): no staff login, only the menu. */
  menu: boolean;
  /**
   * The kassa this phone last connected to (pairing or phone sign-in). Kept through sign-out and «Kassadan uzish»: the
   * phone sign-in probes it first before scanning the Wi-Fi.
   */
  lastServer: ServerAddress | null;
  /**
   * Signed in through pos-cloud (super admin / biznes egasi, from anywhere): the cloud session and the restaurant in
   * use. Then `server`, `deviceToken` and `staffToken` stay null and `staff` is the person as that kassa sees them.
   */
  remote: RemoteSaved | null;
  /**
   * A super admin / biznes egasi on the restaurant Wi-Fi opened this restaurant's kassa view from their home
   * («Restoranni ochish»). Remotely the picked restaurant (`remote.restaurantId`) says the same.
   */
  opened: boolean;
};

export const EMPTY: Saved = {
  server: null,
  demo: false,
  restaurant: null,
  deviceToken: null,
  staffToken: null,
  expiresAt: null,
  staff: null,
  mode: null,
  kitchenStations: null,
  menu: false,
  lastServer: null,
  remote: null,
  opened: false,
};

const KEY = 'aethera-pos.session.v1';

export async function loadSaved(): Promise<Saved> {
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    return raw ? { ...EMPTY, ...(JSON.parse(raw) as Partial<Saved>) } : EMPTY;
  } catch {
    // An unreadable store (restored backup, changed key) is a fresh start, not a crash.
    return EMPTY;
  }
}

export async function storeSaved(saved: Saved): Promise<void> {
  await SecureStore.setItemAsync(KEY, JSON.stringify(saved));
}

/**
 * A super admin / biznes egasi starts every app launch on their own home (owner 2026-12-20), never on a kassa view
 * left open last time — nor on the hub that a session saved by an older version (the restaurant picker) still holds.
 * Everyone else keeps their saved screen.
 */
export function homeFirst(saved: Saved): Saved {
  if (saved.remote) {
    if (saved.remote.restaurantId === null && saved.staff === null) return saved;
    return { ...saved, remote: { ...saved.remote, restaurantId: null }, restaurant: null, staff: null, mode: null, kitchenStations: null };
  }
  if (saved.staff?.cloud_role && (saved.opened || saved.mode !== null)) return { ...saved, opened: false, mode: null };
  return saved;
}

/** The mode a staff role lands in; null = the person picks (director/admin, manager, cashier, roles this app does not know). */
export function modeForRole(role: Staff['role']): Mode | null {
  if (role === 'waiter') return 'waiter';
  if (role === 'cook') return 'kitchen';
  return null;
}

/** Stop-list switches (kassa 0.1.3): kitchen staff, the manager and the director. */
export const canStop = (staff: Staff | null) => staff?.role === 'cook' || staff?.role === 'manager' || staff?.role === 'admin';

/**
 * Void a dish (reason required), only on an open bill. Before the cook starts it (`new`): its waiter, the cashier, a
 * manager, the director. Once started: a manager or the director only (PM 2026-12-11; the kassa also lets the cashier,
 * the phone does not). Cooked (`ready` / `served`, «otkaz»): a manager or the director, and only when the kassa takes it
 * (`cooked` = kassa 0.1.15+; older ones answer 409 to everyone).
 */
export const canVoidItem = (
  staff: Staff | null,
  order: Pick<Order, 'waiter_id' | 'status'>,
  item: Pick<OrderItem, 'status'>,
  cooked: boolean,
) => {
  if (order.status !== 'open') return false;
  const boss = staff?.role === 'manager' || staff?.role === 'admin';
  if (item.status === 'ready' || item.status === 'served') return boss && cooked;
  if (item.status === 'started') return boss;
  if (item.status !== 'new') return false;
  return boss || staff?.role === 'cashier' || (staff?.role === 'waiter' && order.waiter_id === staff.id);
};

/** «Stol boʻshadi»: the bill's own waiter, a manager, the director; only while the bill is open. */
export const canFreeTable = (staff: Staff | null, order: Pick<Order, 'waiter_id' | 'status'>) =>
  order.status === 'open' &&
  (staff?.role === 'manager' || staff?.role === 'admin' || (staff?.role === 'waiter' && order.waiter_id === staff.id));

/** A staff token past its expiry is treated as signed out before the server has to say so. */
export const isExpired = (expiresAt: string | null, now = Date.now()) =>
  expiresAt !== null && Number.isFinite(Date.parse(expiresAt)) && Date.parse(expiresAt) <= now;

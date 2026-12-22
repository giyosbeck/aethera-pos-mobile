import { canBatch } from './batches';
import type { Staff } from './contract';
import { canControl } from './control';
import { canSell } from './sales';
import { canStop } from './session-store';
import type { SupportState } from './support';

export type HubTile = 'purchases' | 'batches' | 'stopList' | 'staff' | 'control' | 'waiter' | 'kitchen';

/** What the paired kassa has (each a 404 probe) and whether its menu carries a stop-list at all. */
export type HubSupport = { batches: boolean; staff: boolean; control: boolean; stopList: boolean };

/**
 * A tile a restaurant can switch off (kassa `features_off`, owner 2026-12-20: Sinov keeps stock elsewhere): shown
 * only once the kassa said it is not off. `undefined` = not known yet → hidden, so it never blinks away under a finger.
 */
const switchedOn = (off: ReadonlySet<string> | undefined, feature: 'purchases' | 'batches') => off !== undefined && !off.has(feature);

/** «Zakupka»: the manager buys at the market and records it from the phone (owner, Namuna 2026-12-10); the director too. */
export const canPurchase = (staff: Staff | null) => staff?.role === 'manager' || staff?.role === 'admin';

/**
 * The home of everyone without a fixed screen — manager, director, cashier, a role newer than this app. Never empty
 * (the manager saw only «which mode?» and called it blank): the two device modes are always there; the rest follow the
 * role and what this kassa has (404 → hidden), except Zakupka, which stays and says which kassa it needs. Zakupka and
 * Zagotovka also hide where the restaurant switched them off (`off`, {@link switchedOn}).
 */
export function hubTiles(staff: Staff | null, support: HubSupport, off: ReadonlySet<string> | undefined): HubTile[] {
  return [
    ...(canPurchase(staff) && switchedOn(off, 'purchases') ? (['purchases'] as const) : []),
    ...(canBatch(staff) && support.batches && switchedOn(off, 'batches') ? (['batches'] as const) : []),
    ...(canStop(staff) && support.stopList ? (['stopList'] as const) : []),
    ...(canControl(staff) && support.staff ? (['staff'] as const) : []),
    ...(canControl(staff) && support.control ? (['control'] as const) : []),
    'waiter',
    'kitchen',
  ];
}

export type KitchenAction = 'batches' | 'sales' | 'stopList' | 'settings';

/**
 * The kitchen home's labelled buttons. A cook gets Zagotovka, Stop-list and Sozlamalar — never «Sotuv» (owner
 * 2026-12-10: a batch already adds its pieces to today's «bor son»); a manager or director on «Oshxona ekrani» keeps it.
 */
export function kitchenActions(
  staff: Staff | null,
  support: { batches: boolean; sales: boolean; stopList: boolean },
  off: ReadonlySet<string> | undefined,
): KitchenAction[] {
  return [
    ...(canBatch(staff) && support.batches && switchedOn(off, 'batches') ? (['batches'] as const) : []),
    ...(canSell(staff) && support.sales ? (['sales'] as const) : []),
    ...(canStop(staff) && support.stopList ? (['stopList'] as const) : []),
    'settings',
  ];
}

/**
 * The Zakupka tile: opens unless the kassa said 404 (older than 0.1.11 → «kassani yangilang»). A probe still on its way,
 * a 403 or a network error opens the screen, which says what is wrong — the tile never claims an upgrade it cannot know.
 */
export const purchasesTile = (state: SupportState): { note: 'hub.purchasesNote' | 'hub.purchasesUnsupported'; opens: boolean } =>
  state === 'no' ? { note: 'hub.purchasesUnsupported', opens: false } : { note: 'hub.purchasesNote', opens: true };


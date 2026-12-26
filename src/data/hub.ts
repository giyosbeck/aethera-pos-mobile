import { canBatch } from './batches';
import type { Staff } from './contract';
import { canControl } from './control';
import { canSell } from './sales';
import { canStop } from './session-store';
import type { SupportState } from './support';
import { switchedOn } from './version';

export type HubTile = 'purchases' | 'batches' | 'stopList' | 'staff' | 'control' | 'waiter' | 'kitchen';

/** What the paired kassa has (each a 404 probe) and whether its menu carries a stop-list at all. */
export type HubSupport = { batches: boolean; staff: boolean; control: boolean; stopList: boolean };

/** «Zakupka»: the manager buys at the market and records it from the phone (owner, Namuna 2026-12-10); the director too. */
export const canPurchase = (staff: Staff | null) => staff?.role === 'manager' || staff?.role === 'admin';

/**
 * The home of everyone without a fixed screen — manager, director, cashier, a role newer than this app. Never empty
 * (the manager saw only «which mode?» and called it blank): the waiter mode is always there; the rest follow the role
 * and what this kassa has (404 → hidden), except Zakupka, which stays and says which kassa it needs. Zakupka, Zagotovka,
 * Stop-list and «Oshxona ekrani» also hide where the restaurant switched them off (`off`, {@link switchedOn}).
 */
export function hubTiles(staff: Staff | null, support: HubSupport, off: ReadonlySet<string> | undefined): HubTile[] {
  return [
    ...(canPurchase(staff) && switchedOn(off, 'purchases') ? (['purchases'] as const) : []),
    ...(canBatch(staff) && support.batches && switchedOn(off, 'batches') ? (['batches'] as const) : []),
    ...(canStop(staff) && support.stopList && switchedOn(off, 'stoplist') ? (['stopList'] as const) : []),
    ...(canControl(staff) && support.staff ? (['staff'] as const) : []),
    ...(canControl(staff) && support.control ? (['control'] as const) : []),
    'waiter',
    ...(switchedOn(off, 'kitchen') ? (['kitchen'] as const) : []),
  ];
}

/** Plain mode: what the restaurant bought first — the camera's «Nazorat», then the tables, then the people. */
const PLAIN_ORDER: readonly HubTile[] = ['control', 'waiter', 'staff'];

export const plainTiles = (tiles: readonly HubTile[]): HubTile[] => [
  ...PLAIN_ORDER.filter((tile) => tiles.includes(tile)),
  ...tiles.filter((tile) => !PLAIN_ORDER.includes(tile)),
];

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
    ...(canStop(staff) && support.stopList && switchedOn(off, 'stoplist') ? (['stopList'] as const) : []),
    'settings',
  ];
}

/**
 * The Zakupka tile: opens unless the kassa said 404 (older than 0.1.11 → «kassani yangilang»). A probe still on its way,
 * a 403 or a network error opens the screen, which says what is wrong — the tile never claims an upgrade it cannot know.
 */
export const purchasesTile = (state: SupportState): { note: 'hub.purchasesNote' | 'hub.purchasesUnsupported'; opens: boolean } =>
  state === 'no' ? { note: 'hub.purchasesUnsupported', opens: false } : { note: 'hub.purchasesNote', opens: true };


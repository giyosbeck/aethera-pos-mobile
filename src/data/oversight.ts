import type { ListedDevice, OtkazRow } from './contract';

/**
 * Kassa 0.1.15, the manager's phone: «Tushum» bill by bill, «Otkaz» (who cancelled or discounted what, and why), and
 * the paired devices with «Uzish». Manager and director only (`canControl`); an older kassa answers 404 on all four,
 * so one probe (`/v1/devices`, the lightest) decides for all of them.
 */

/** What an audit row is, for its label; `null` = an action this app does not know (the contract: skip it). */
export type OtkazKind = 'cooked' | 'dish' | 'bill' | 'discount' | 'discountOff' | 'service' | 'sale' | 'spisat' | 'ombor' | 'purchase';

/** A key of the stored `details` (any shape, or null when the kassa could not read it as JSON). */
const detail = (details: unknown, key: string): unknown =>
  typeof details === 'object' && details !== null && !Array.isArray(details) ? (details as Record<string, unknown>)[key] : undefined;

/** `item.void` of a dish already cooked (`details.from` ready / served): the «otkaz» loss, not a plain cancel. */
export const isCookedOtkaz = (row: Pick<OtkazRow, 'action' | 'details'>): boolean => {
  const from = detail(row.details, 'from');
  return row.action === 'item.void' && (from === 'ready' || from === 'served');
};

export function otkazKind(row: Pick<OtkazRow, 'action' | 'details'>): OtkazKind | null {
  switch (row.action) {
    case 'item.void':
      return isCookedOtkaz(row) ? 'cooked' : 'dish';
    case 'order.void':
      return 'bill';
    case 'order.discount':
      // `details.kind: null` = the discount was taken off; a row without details (older kassa) is a discount given.
      return detail(row.details, 'kind') === null ? 'discountOff' : 'discount';
    case 'order.service_pct':
      return 'service';
    case 'station.sale_void':
      return 'sale';
    case 'stock.spisat_void':
      return 'spisat';
    case 'ombor.spisat_void':
      return 'ombor';
    case 'purchase.voided':
      return 'purchase';
    default:
      return null;
  }
}

/** The rows this app can name, in the kassa's order (unknown actions are left out, as the contract asks). */
export const knownOtkaz = (rows: OtkazRow[]): { row: OtkazRow; kind: OtkazKind }[] =>
  rows.flatMap((row) => {
    const kind = otkazKind(row);
    return kind === null ? [] : [{ row, kind }];
  });

/** A lowered service percent (`details.old` → `details.new`), or null when the row does not carry both. */
export function serviceChange(row: Pick<OtkazRow, 'details'>): { from: number; to: number } | null {
  const from = detail(row.details, 'old');
  const to = detail(row.details, 'new');
  return typeof from === 'number' && typeof to === 'number' ? { from, to } : null;
}

/** Pages of a paged list as one list, oldest page first (each page is newest-first already). */
export const flatPages = <T, P>(pages: P[] | undefined, pick: (page: P) => T[]): T[] => (pages ?? []).flatMap(pick);

/** «Uzish» is offered on any paired device except the phone asking (the kassa says 409 `own_device`: use «Chiqish»). */
export const canRevoke = (device: Pick<ListedDevice, 'this_device' | 'revoked_at'>) => !device.this_device && device.revoked_at === null;

/** The kinds this app names; a newer one is shown as it comes. */
export const DEVICE_KINDS = ['phone', 'tablet', 'display', 'kiosk', 'camera', 'menu'] as const;
export type KnownDeviceKind = (typeof DEVICE_KINDS)[number];
export const knownDeviceKind = (kind: string): KnownDeviceKind | null =>
  (DEVICE_KINDS as readonly string[]).includes(kind) ? (kind as KnownDeviceKind) : null;

import { UNATTENDED_FRESH_MS } from './changes';
import type { Table, TablesResponse } from './contract';

/** Whole minutes: a waiter reads «4 daqiqa», never «4:12». */
export const minutesOf = (ms: number): number => Math.max(0, Math.floor(ms / 60_000));

/** When the camera last said guests sat down, per table (`table_seated` in the feed), for this app run. */
let seatings: ReadonlyMap<string, number> = new Map();

/** A «mehmon oʻtirdi» this phone heard: the next «ofitsiant kelmadi» at that table counts the wait from here. */
export function rememberSeating(table: string, at: string): void {
  const time = Date.parse(at);
  if (Number.isFinite(time)) seatings = new Map([...seatings, [table, time]]);
}

/** A seating older than this belongs to an earlier party. */
const SAME_VISIT_MS = 30 * 60_000;

/** When the guests of a message raised at `at` sat down; null = this phone did not hear it (opened from a push). */
export function seatedBefore(table: string, at: number): number | null {
  const seated = seatings.get(table);
  return seated !== undefined && seated <= at && at - seated <= SAME_VISIT_MS ? seated : null;
}

/** The table a camera message names, as the kassa has it now; null = not loaded, or no table of that name. */
export const tableNamed = (tables: TablesResponse | undefined, name: string): Table | null =>
  tables?.zones.flatMap((zone) => zone.tables).find((table) => table.name.trim() === name.trim()) ?? null;

/**
 * «Mehmon oʻtirdi» at a table whose bill is older than this: the earlier guests' bill, never ended. A younger one is
 * these guests' own: the message is stamped when the camera is sure (about half a minute after they sit), and a waiter
 * may open the table while leading them to it. Too long a time only hides the advice; too short would end a live bill.
 */
export const SAME_GUESTS_MS = 10 * 60_000;

/** The table still has the bill of guests who sat there before those of the message raised at `at`. */
export const hasEarlierBill = (table: Table | null, at: number): boolean =>
  table?.open_order ? at - Date.parse(table.open_order.opened_at) > SAME_GUESTS_MS : false;

/**
 * What the waiter's page of an «ofitsiant kelmadi» may truthfully say. A waiter cannot read the camera's own list, so
 * the end of a wait shows only as a bill opened at that table since (the rule the kassa's pushes use). Without one the
 * guests are taken to wait still, for as long as the message is fresh; after that nobody here knows, and the page says
 * only when the message came.
 */
export type Wait = { state: 'came' } | { state: 'waiting'; minutes: number; since: 'seated' | 'message' } | { state: 'old' };

export function waitOf(table: Table | null, at: number, seated: number | null, now: number): Wait {
  const opened = table?.open_order ? Date.parse(table.open_order.opened_at) : Number.NaN;
  if (opened >= at) return { state: 'came' };
  if (now - at > UNATTENDED_FRESH_MS) return { state: 'old' };
  return { state: 'waiting', minutes: minutesOf(now - (seated ?? at)), since: seated === null ? 'message' : 'seated' };
}

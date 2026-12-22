import type { DishDay, SpisatRequest, Staff, StationDay } from './contract';
import { parseCount } from './sales';
import { useSupportState, type SupportState } from './support';

/**
 * «Spisat» (owner 2026-12-10, kassa 0.1.13): nothing rolls into tomorrow. What a station made and did not sell is written
 * off by its cook (today only) or by a manager / the director (today or yesterday); whatever nobody wrote off stays in
 * its day as «hisobsiz» and the cook answers for it. A cook without a station gets the kassa's 403 (set it in Xodimlar).
 */
export const canWriteOff = (staff: Staff | null) => staff?.role === 'cook' || staff?.role === 'manager' || staff?.role === 'admin';
/** Only a manager or the director cancels a write-off (with a reason); the pieces go back to that day. */
export const canVoidWriteOff = (staff: Staff | null) => staff?.role === 'manager' || staff?.role === 'admin';

/** `YYYY-MM-DD` of the day before (calendar arithmetic on the date itself, no time zone involved). */
export function previousDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! - 1)).toISOString().slice(0, 10);
}

/** The days this person may write off: a cook today only, a manager or the director also yesterday (kassa rule). */
export const writeOffDays = (staff: Staff | null, today: string): string[] =>
  canVoidWriteOff(staff) ? [today, previousDay(today)] : [today];

/** The kassa's days for one date (one per station), stations with nothing tracked that day left out. */
export const daysOn = (days: readonly StationDay[], day: string): StationDay[] => days.filter((d) => d.day === day && d.items.length > 0);

/**
 * The dish an open «Spisat» sheet is about, as the kassa has it now: the same dish on the day the sheet was opened on
 * (a refetch after midnight moves «today», never the sheet's day), with that day's fresh `qoldi`; the opened row if the
 * day is no longer in the list.
 */
export const dishOnDay = (days: readonly StationDay[], day: string, opened: DishDay): DishDay =>
  daysOn(days, day)
    .flatMap((d) => d.items)
    .find((i) => i.menu_item_id === opened.menu_item_id) ?? opened;

/** Sold more than written down: «zagotovka yozilmagan: −N» (the kassa shows exactly this). null when nothing is missing. */
export const unwritten = (qoldi: number): number | null => (qoldi < 0 ? -qoldi : null);

/** «Hammasi (N)» or a typed part: always an explicit choice, never an empty field meaning «all». */
export type SpisatChoice = { all: true } | { all: false; qty: string };

/**
 * The request for writing off `item` on `day`, or null while the choice is not valid. «Hammasi» sends the number the
 * cook saw (`qoldi`), not «whatever is left by then»: a dish sold meanwhile answers 409 `too_many` instead of writing off
 * something nobody looked at. The day is always sent, so a screen left open over midnight writes off the day it shows.
 */
export function toSpisatRequest(item: DishDay, day: string, choice: SpisatChoice, reason: string, ref: string): SpisatRequest | null {
  if (item.qoldi <= 0) return null;
  const qty = choice.all ? item.qoldi : parseCount(choice.qty, 1, item.qoldi);
  if (qty === null) return null;
  const why = reason.trim();
  return { menu_item_id: item.menu_item_id, qty, day, client_ref: ref, ...(why ? { reason: why.slice(0, 200) } : {}) };
}

/** Kassa 0.1.13+ only (the spisat list is new there); a 403 (cook without a station) is not «no». */
export const useSpisatSupport = (enabled: boolean): SupportState => useSupportState('spisat', enabled);

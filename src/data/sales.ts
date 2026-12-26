import type { Staff } from './contract';
import { useSupported } from './support';
import { useSection } from './version';

/**
 * «Sotuv» (kassa 0.1.5): the till, the manager and the director. Not cooks (owner 2026-12-10: «sotuv kerak emas, faqat
 * zagotovka yetadi» — a batch already adds its pieces to today's «bor son»), not waiters.
 */
export const canSell = (staff: Staff | null) => staff?.role === 'cashier' || staff?.role === 'manager' || staff?.role === 'admin';

/**
 * The station's day in pieces: «bor son», sold and left. Sold = `to_tables`: every sale goes through the kassa (hall
 * tables and its «Olib ketish» S-tables alike). No money here — the station never takes any (owner, 2026-12-10).
 * `otkaz` (kassa 0.1.15; 0 before): cooked for a table, then cancelled — used up, not sold, so start − sold − otkaz = left.
 */
export const stationDay = (stock: { start: number; to_tables: number; remaining: number; otkaz?: number }) => ({
  start: stock.start,
  sold: stock.to_tables,
  otkaz: stock.otkaz ?? 0,
  remaining: stock.remaining,
});

/** Evening count against the kassa: `diff = counted − remaining` (contract), so below zero = pieces missing. */
export const countDiff = (diff: number): { kind: 'less' | 'more' | 'none'; n: number } =>
  diff < 0 ? { kind: 'less', n: -diff } : diff > 0 ? { kind: 'more', n: diff } : { kind: 'none', n: 0 };

/** A whole number from the number pad (thousand spaces allowed) inside [min, max]; anything else is null. */
export function parseCount(text: string, min: number, max: number): number | null {
  const digits = text.replace(/\s/g, '');
  if (!/^\d{1,9}$/.test(digits)) return null;
  const n = Number(digits);
  return n >= min && n <= max ? n : null;
}

/** «14:05» in the phone's time zone (the kassa sends UTC). */
export const clock = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/**
 * «Sotuv» entries show only when the kassa answers `/v1/station-stock` (0.1.5+; older ones say 404) and the restaurant
 * did not switch it off (`sales`).
 */
export function useSalesSupported(): boolean {
  const on = useSection('sales');
  return useSupported('sales', on) && on;
}

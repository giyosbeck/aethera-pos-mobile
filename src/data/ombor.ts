import { parseQtyMilli } from './batches';
import type { OmborCountRequest } from './contract';
import { clock } from './sales';
import { useSupportState, type SupportState } from './support';

/**
 * «Sanash (hozir bor)» (kassa 0.1.13 ombor): what is really there now becomes the product's qoldiq; the kassa keeps the
 * difference to its own number as a correction. «0» is a real answer (nothing left), unlike a purchase amount.
 */
export function toCountRequest(text: string, note: string): OmborCountRequest | null {
  const qty = text.replace(/\s/g, '') === '0' ? 0 : parseQtyMilli(text);
  if (qty === null) return null;
  const why = note.trim();
  return { qty_milli: qty, ...(why ? { note: why.slice(0, 200) } : {}) };
}

/** Kassa 0.1.13+ only; manager and director (a cook gets 403, the app does not ask). */
export const useOmborSupport = (enabled: boolean): SupportState => useSupportState('ombor', enabled);

/** «10.12 23:02» in the phone's time zone: when the ombor count started, when a product was last counted. */
export const stamp = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')} ${clock(iso)}`;
};

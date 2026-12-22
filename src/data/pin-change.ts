import type { Role, Staff } from './contract';

/** The kassa has the own-PIN change: it then always sends `pin_initial`; an older kassa (Namuna) sends no key. */
export const pinChangeSupported = (staff: Staff | null): boolean => typeof staff?.pin_initial === 'boolean';

/**
 * Roles that keep the given PIN without being asked (owner 2026-12-20, later that day: «PIN = last 4 digits of the
 * phone, no prompt»). They can still change it in Sozlamalar. The cashier gets a random PIN and the reminder (PM).
 */
const NO_REMINDER: readonly Role[] = ['waiter', 'cook'];

/**
 * The «PIN kodingizni oʻzgartirib qoʻying» reminder (owner 2026-12-20: asked, never forced): while the PIN is still the
 * one an admin or the staff import gave — cashiers, managers and directors ({@link NO_REMINDER}). «Keyinroq» answers for
 * this sign-in only (`later` = its token), so the next sign-in asks again.
 */
export const remindPin = (staff: Staff | null, token: string | null, later: string | null): boolean =>
  staff?.pin_initial === true && !NO_REMINDER.includes(staff.role) && token !== null && token !== later;

/**
 * Which PIN sheet the signed-in person gets: `mandatory` (a restricted session — `must_change_pin`, from the phone
 * sign-in or a 403 `pin_change_required` — only «Saqlash» or «Chiqish») wins over the soft `reminder`; null = none.
 */
export function pinSheetMode(staff: Staff | null, token: string | null, later: string | null): 'mandatory' | 'reminder' | null {
  if (token === null || staff === null) return null;
  if (staff.must_change_pin === true) return 'mandatory';
  return remindPin(staff, token, later) ? 'reminder' : null;
}

export type PinDraftProblem = 'short' | 'mismatch' | 'same';

/** Checked on the phone before the kassa sees it: the kassa's 4–8 digits, typed twice the same, not the current PIN. */
export function pinDraftProblem(current: string, next: string, repeat: string): PinDraftProblem | null {
  if (!/^\d{4,8}$/.test(next)) return 'short';
  if (next !== repeat) return 'mismatch';
  if (next === current) return 'same';
  return null;
}

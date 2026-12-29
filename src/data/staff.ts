import type { Role, Staff, StaffBody } from './contract';
import { normalizePhone } from './phone';
import { switchedOn } from './version';

const ROLES: readonly Role[] = ['waiter', 'cook', 'cashier', 'manager', 'admin'];

/** The kassa's ladder 2 rank (crates/core staff.rs `rank`): super admin 5, owner 4, director 3, manager 2, the rest 1. */
function rank(role: Role, cloud: Staff['cloud_role']): number {
  if (cloud === 'superadmin') return 5;
  if (cloud === 'owner') return 4;
  return role === 'admin' ? 3 : role === 'manager' ? 2 : 1;
}

/**
 * Roles a person may add or edit, as the kassa decides (it enforces it too, 403; this only shapes the screen). Ladder 2
 * (health `role_ladder`, owner 2026-12-20): strictly below oneself — the manager adds cashiers, waiters and cooks, the
 * director also managers, the owner and super admin also directors. Older kassa (Namuna 0.1.19): the director —
 * everyone, the manager — waiters and kitchen staff.
 */
export function manageableRoles(staff: Staff | null, ladder = 1): Role[] {
  if (!staff) return [];
  if (ladder >= 2) {
    const mine = rank(staff.role, staff.cloud_role ?? null);
    return mine > 1 ? ROLES.filter((role) => rank(role, null) < mine) : [];
  }
  if (staff.role === 'admin') return [...ROLES];
  if (staff.role === 'manager') return ['waiter', 'cook'];
  return [];
}

/**
 * Role chips in the Xodimlar form: the roles a person may set, without those the restaurant switched off (kassa
 * `features_off`: `kitchen` = cooks, `cashier`; not known yet → left out). A person who already has such a role keeps its
 * chip (`current`), so the form never shows someone without a role or changes it by itself.
 */
export const offeredRoles = (roles: readonly Role[], off: ReadonlySet<string> | undefined, current: Role | null = null): Role[] =>
  roles.filter(
    (role) => role === current || ((role !== 'cook' || switchedOn(off, 'kitchen')) && (role !== 'cashier' || switchedOn(off, 'cashier'))),
  );

/**
 * Role chips for a NEW person; the form starts on the first one. Whoever may add managers (the director, the business
 * owner) starts on «Menejer»: they add only their managers, and managers add the waiters and cooks (owner 2026-12-29).
 * «Ofitsiant» stood there before, so a manager could be saved as a waiter by mistake.
 */
export const newPersonRoles = (offered: readonly Role[]): Role[] =>
  offered.includes('manager') ? ['manager', ...offered.filter((role) => role !== 'manager')] : [...offered];

/** The Xodimlar form. `phone` starts empty every time: the kassa never returns a number (write-only). */
export type StaffDraft = { id: string | null; name: string; role: Role; station: string | null; pin: string; active: boolean; phone: string };

/** An empty phone field keeps the stored number; anything typed must be a valid number. */
export const staffPhoneOk = (phone: string): boolean => phone.trim() === '' || normalizePhone(phone) !== null;

/**
 * Roles whose PIN may be the phone's last 4 digits. Not the cashier (PM 2026-12-20: the cashier handles money) nor a
 * manager or director (security review): anyone who knows the number could sign in as them.
 */
const PHONE_PIN_ROLES: readonly Role[] = ['waiter', 'cook'];

/**
 * A new waiter or cook added with a phone and no PIN gets the phone's last 4 digits (owner 2026-12-20: «name + phone →
 * PIN = last 4»), the same rule as the staff import. `null` = a PIN must be typed or made random.
 */
export function defaultPin(draft: StaffDraft): string | null {
  if (draft.id !== null || draft.pin.trim() !== '' || !PHONE_PIN_ROLES.includes(draft.role)) return null;
  const phone = draft.phone.trim() === '' ? null : normalizePhone(draft.phone);
  return phone ? phone.slice(-4) : null;
}

/**
 * What the form sends. An empty phone leaves the key out (the kassa keeps the stored number; `""` would erase it); a
 * typed one goes as the kassa's 9 digits. No PIN typed for a new waiter or cook → {@link defaultPin}.
 */
export function staffBody(draft: StaffDraft): StaffBody {
  const phone = draft.phone.trim() === '' ? null : normalizePhone(draft.phone);
  return {
    name: draft.name.trim(),
    role: draft.role,
    station: draft.role === 'cook' ? draft.station : null,
    pin: draft.pin.trim() || (defaultPin(draft) ?? ''),
    active: draft.active,
    ...(phone ? { phone } : {}),
  };
}

/**
 * Who gets which first PIN when the form's PIN is left empty (owner via PM 2026-12-20): waiters and kitchen the last 4
 * digits of their phone; a cashier, manager or director a random one, shown once to whoever adds them, and asked to
 * change it (the kassa marks it given, `pin_initial`).
 */
const RANDOM_FIRST_PIN: readonly Role[] = ['cashier', 'manager', 'admin'];

export type FirstPin = { pin: string; from: 'typed' | 'phone' | 'random' };

/**
 * The PIN a NEW person is saved with, or null when the form cannot make one (no PIN typed and no valid phone for a
 * role that takes the phone's digits). Editing never invents one: an empty PIN keeps the old.
 */
export function firstPin(draft: StaffDraft, randomPin: () => string): FirstPin | null {
  const typed = draft.pin.trim();
  if (typed !== '' || draft.id !== null) return { pin: typed, from: 'typed' };
  const phonePin = defaultPin(draft);
  if (phonePin) return { pin: phonePin, from: 'phone' };
  return RANDOM_FIRST_PIN.includes(draft.role) ? { pin: randomPin(), from: 'random' } : null;
}

/** Six digits from four random bytes (the 2^32 range over 10^6 skews by under 0.03%: fine for a PIN that is changed). */
export function pinFromBytes(bytes: Uint8Array): string {
  const n = ((bytes[0] ?? 0) * 2 ** 24 + (bytes[1] ?? 0) * 2 ** 16 + (bytes[2] ?? 0) * 2 ** 8 + (bytes[3] ?? 0)) % 1_000_000;
  return String(n).padStart(6, '0');
}

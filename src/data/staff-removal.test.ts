import { messageOf, signInMessageOf } from '../i18n/errors';
import { uz, type Key } from '../i18n/dictionary';

import { authActionOf } from './auth-errors';
import type { Staff, StaffRow } from './contract';
import { ApiError, NetworkError } from './http';
import { routeFor } from './route';
import { EMPTY, type Saved } from './session-store';
import { deletedPhoneOwner, mayRemove, visibleStaff } from './staff-removal';

/**
 * Staff soft delete (owner 2026-12-20): «ofitsiant ketgandan keyin toʻliq oʻchirib yuborish boʻlmaydi»; «menejer
 * oʻchirsa, u odam darhol programmadan chiqib ketsin». The phone hides deleted people, offers «Oʻchirish» / «Qayta
 * tiklash» only on the ladder, turns a deleted person's number into a restore offer, and drops a deleted person's
 * phone back to the PIN screen at the next 401.
 */
const t = (key: Key) => uz[key];
const person = (id: string, role: Staff['role'], extra: Partial<StaffRow> = {}): StaffRow => ({
  id, name: id, role, station: null, active: true, telegram: false, ...extra,
});
const me = (role: Staff['role']): Staff => ({ id: 'me', name: 'Men', role });
const apiError = (status: number, code: string, extra: Record<string, unknown> = {}) =>
  new ApiError(status, { error: { code, message: `kassa: ${code}` }, ...extra });

describe('the Xodimlar list hides deleted people', () => {
  const rows = [
    person('Zafar', 'waiter'),
    person('Botir', 'cook', { active: false }),
    { ...person('Vali', 'waiter', { active: false }), deleted_at: '2026-12-20T10:00:00Z' } as StaffRow,
    person('Aziz', 'cashier'),
  ];

  it('shows everyone not deleted, working people first then by name, switched-off people still listed', () => {
    expect(visibleStaff(rows, 'current').map((r) => r.id)).toEqual(['Aziz', 'Zafar', 'Botir']);
  });

  it('never shows a deleted row among current staff, even if a kassa sent one there', () => {
    expect(visibleStaff(rows, 'current').some((r) => r.id === 'Vali')).toBe(false);
  });

  it('shows nothing from the main list under «Oʻchirilganlar» (that list is its own request)', () => {
    expect(visibleStaff(rows, 'deleted')).toEqual([]);
  });

  it('does not reorder the list it was given (the query cache stays as the kassa sent it)', () => {
    const before = rows.map((r) => r.id);
    visibleStaff(rows, 'current');
    expect(rows.map((r) => r.id)).toEqual(before);
  });
});

describe('who may delete or restore (the same ladder as editing)', () => {
  it('lets the director remove the roles below him', () => {
    for (const role of ['waiter', 'cook', 'cashier', 'manager'] as const) expect(mayRemove(me('admin'), person(role, role))).toBe(true);
  });

  it('lets the manager remove waiters and kitchen staff only', () => {
    expect(mayRemove(me('manager'), person('w', 'waiter'))).toBe(true);
    expect(mayRemove(me('manager'), person('c', 'cook'))).toBe(true);
    expect(mayRemove(me('manager'), person('m', 'manager'))).toBe(false);
    expect(mayRemove(me('manager'), person('d', 'admin'))).toBe(false);
  });

  it('follows the kassa\'s ladder 2 (role_ladder): the manager also removes a cashier, the director no other director', () => {
    expect(mayRemove(me('manager'), person('k', 'cashier'), 2)).toBe(true);
    expect(mayRemove(me('manager'), person('m', 'manager'), 2)).toBe(false);
    expect(mayRemove(me('admin'), person('d', 'admin'), 2)).toBe(false);
    expect(mayRemove(me('admin'), person('m', 'manager'), 2)).toBe(true);
  });

  it('never offers it to waiters, cooks, cashiers or a signed-out phone', () => {
    for (const role of ['waiter', 'cook', 'cashier'] as const) expect(mayRemove(me(role), person('w', 'waiter'))).toBe(false);
    expect(mayRemove(null, person('w', 'waiter'))).toBe(false);
  });

  it('never offers deleting yourself (you would lock yourself out)', () => {
    expect(mayRemove(me('admin'), person('me', 'admin'))).toBe(false);
  });

  it('never offers it on a cloud identity: the biznes egasi leaves in the cloud (the kassa says 403 cloud_managed)', () => {
    expect(mayRemove(me('admin'), person('own', 'admin', { cloud_role: 'owner' }))).toBe(false);
  });
});

describe('a new hire on a deleted person\'s number', () => {
  it('names the deleted person when the kassa sends their id, so the screen offers «Qayta tiklash»', () => {
    expect(deletedPhoneOwner(apiError(409, 'phone_deleted_staff', { staff_id: 'stf-9' }))).toBe('stf-9');
  });

  it('offers nothing when the kassa keeps the id back (the viewer may not restore that person)', () => {
    expect(deletedPhoneOwner(apiError(409, 'phone_deleted_staff'))).toBeNull();
  });

  it('is not confused with a plain clash or other failures', () => {
    expect(deletedPhoneOwner(apiError(409, 'phone_taken', { staff_id: 'stf-9' }))).toBeNull();
    expect(deletedPhoneOwner(new NetworkError('down'))).toBeNull();
    expect(deletedPhoneOwner(null)).toBeNull();
  });

  it("shows the kassa's own sentence (it asks «tiklaysizmi?»)", () => {
    expect(messageOf(apiError(409, 'phone_deleted_staff', { staff_id: 'stf-9' }), t)).toBe('kassa: phone_deleted_staff');
  });
});

describe('a deleted person is out of the app at once', () => {
  const signedIn: Saved = {
    ...EMPTY,
    server: { host: '192.168.1.10', port: 7070 },
    deviceToken: 'dev-1',
    staffToken: 'tok-1',
    staff: { id: 'stf-1', name: 'Vali', role: 'waiter' },
    mode: 'waiter',
  };

  it('reads the next 401 (the kassa ended every session of theirs) as «PIN again» and lands on the PIN screen', () => {
    expect(authActionOf(apiError(401, 'token_invalid'), signedIn)).toBe('signout');
    // What `handleAuthError` does for 'signout' (session.tsx `signedOut`): the device stays paired, the person goes.
    const after: Saved = { ...signedIn, staffToken: null, expiresAt: null, staff: null, mode: null };
    expect(routeFor(after)).toBe('login');
    expect(after.deviceToken).toBe('dev-1');
  });

  it("shows the kassa's «Siz oʻchirilgansiz» on both sign-in screens, never «wrong PIN», and does not loop the sign-out", () => {
    const refused = apiError(403, 'account_deleted');
    expect(signInMessageOf(refused, t)).toBe('kassa: account_deleted');
    expect(messageOf(refused, t)).toBe('kassa: account_deleted');
    expect(authActionOf(refused, { staffToken: null, staff: null })).toBeNull();
  });
});

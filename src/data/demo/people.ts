/**
 * Demo staff (kassa 0.1.5): the people who can sign in, Telegram code login and staff management. The engine asks this
 * module who a PIN or a code belongs to; sessions stay in the engine. Erasable TypeScript only (Node runs it too).
 */
import type { LoginStaff, Role, Staff, StaffRow, TelegramLink } from '../contract';

/** `deleted_at` (staff soft delete): set together with `active: false`; the person is kept, never removed. */
export type Person = Staff & { pin: string; active?: boolean; telegram?: boolean; deleted_at?: string | null };
type Body = Record<string, unknown>;
type Fail = (status: number, code: string, message: string) => never;
type Handler = (staff: Staff, body: Body) => unknown;

/** In the demo every linked person gets this code «from Telegram». */
export const DEMO_OTP = '123456';
const ROLES: readonly Role[] = ['waiter', 'cook', 'cashier', 'manager', 'admin'];
const STATIONS = ['oshxona', 'salat', 'kabob', 'tandir', 'bar'];

export function createPeople(seed: readonly Person[], ctx: { fail: Fail; newId: (prefix: string) => string; iso: (ms?: number) => string; now: () => number }) {
  const { fail } = ctx;
  let people: Person[] = seed.map((p) => ({ active: true, telegram: true, ...p, station: p.station ?? null }));

  const row = (p: Person): StaffRow => ({
    id: p.id, name: p.name, role: p.role, station: p.station ?? null, active: p.active !== false, telegram: p.telegram === true,
  });
  const find = (id: unknown): Person => people.find((p) => p.id === id) ?? fail(404, 'not_found', 'Xodim topilmadi');
  const isDeleted = (p: Person) => p.active === false && typeof p.deleted_at === 'string';
  /** Director: anyone. Manager: waiters and kitchen only — both the person as they are and as they will be. */
  const mayManage = (actor: Staff, role: Role) => actor.role === 'admin' || (actor.role === 'manager' && (role === 'waiter' || role === 'cook'));
  const guard = (actor: Staff, ...roles: Role[]) => {
    if (!roles.every((role) => mayManage(actor, role))) fail(403, 'forbidden', "Bu amal sizga ruxsat etilmagan");
  };

  const save = (actor: Staff, id: string | null, body: Body): { staff: StaffRow } => {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const role = body.role as Role;
    if (!name || !ROLES.includes(role)) fail(400, 'bad_request', 'Ism va lavozim kerak');
    const before = id === null ? null : find(id);
    guard(actor, role, ...(before ? [before.role] : []));
    if (before && isDeleted(before)) fail(409, 'staff_deleted', 'Xodim oʻchirilgan — avval qayta tiklang');
    const pin = typeof body.pin === 'string' ? body.pin.trim() : '';
    if ((before === null || pin !== '') && !/^\d{4,8}$/.test(pin)) fail(400, 'bad_request', 'PIN 4–8 raqam');
    if (pin !== '' && people.some((p) => p.pin === pin && p.id !== id)) fail(409, 'pin_taken', 'Bu PIN band — boshqasini tanlang');
    const station = role === 'cook' && typeof body.station === 'string' && STATIONS.includes(body.station) ? body.station : null;
    const next: Person = {
      id: before?.id ?? ctx.newId('stf'), name, role, station, pin: pin || (before?.pin ?? ''),
      active: body.active !== false, telegram: before?.telegram ?? false, deleted_at: null,
    };
    people = before ? people.map((p) => (p.id === next.id ? next : p)) : [...people, next];
    return { staff: row(next) };
  };

  /** Soft delete: the ladder as editing, never oneself; delete switches off and marks, restore switches back on. */
  const remove = (actor: Staff, id: string, action: 'delete' | 'restore'): { staff: StaffRow } => {
    const target = find(id);
    if (target.id === actor.id) fail(403, 'forbidden', 'Oʻzingizni oʻchirib boʻlmaydi');
    guard(actor, target.role);
    const deleting = action === 'delete';
    if (isDeleted(target) !== deleting) {
      const next: Person = { ...target, active: !deleting, deleted_at: deleting ? ctx.iso() : null };
      people = people.map((p) => (p.id === id ? next : p));
    }
    return { staff: row(find(id)) };
  };

  return {
    /** A deleted person's own PIN is told so (403 `account_deleted`), as on the kassa. */
    byPin: (pin: unknown): Person | undefined => {
      const person = people.find((p) => typeof pin === 'string' && p.pin === pin);
      if (person && isDeleted(person)) fail(403, 'account_deleted', 'Siz oʻchirilgansiz — menejerga murojaat qiling');
      return person && person.active !== false ? person : undefined;
    },
    isActive: (id: string) => people.some((p) => p.id === id && p.active !== false),
    loginList: (): { telegram: boolean; staff: LoginStaff[] } => ({
      telegram: true,
      staff: people.filter((p) => p.active !== false).map((p) => ({ id: p.id, name: p.name, role: p.role, station: p.station ?? null, telegram: p.telegram === true })),
    }),
    otpRequest: (body: Body) => {
      const person = find(body.staff_id);
      if (person.active === false) fail(404, 'not_found', 'Xodim topilmadi');
      if (person.telegram !== true) fail(409, 'telegram_not_linked', 'Telegram ulanmagan — PIN bilan kiring');
      return { sent: true, expires_in: 300 };
    },
    /** The person a right code belongs to; a wrong one is 401 (the engine counts it like a wrong PIN). */
    otpCheck: (body: Body): Person => {
      const person = find(body.staff_id);
      if (body.code !== DEMO_OTP || person.active === false) fail(401, 'otp_invalid', 'Kod notoʻgʻri');
      return person;
    },
    match(method: string, path: string): Handler | null {
      if (method === 'GET' && path === '/v1/staff') {
        return (actor, query) => {
          if (actor.role !== 'admin' && actor.role !== 'manager') fail(403, 'forbidden', "Bu amal sizga ruxsat etilmagan");
          if (query.status === 'deleted') {
            const gone = people.filter(isDeleted).sort((a, b) => String(b.deleted_at).localeCompare(String(a.deleted_at)));
            return { staff: gone.map((p) => ({ ...row(p), deleted_at: p.deleted_at })) };
          }
          if (query.status !== undefined) fail(400, 'bad_request', 'status: deleted');
          return { staff: people.filter((p) => !isDeleted(p)).map(row) };
        };
      }
      const removal = /^\/v1\/staff\/([^/]+)\/(delete|restore)$/.exec(path);
      if (method === 'POST' && removal) {
        return (actor) => remove(actor, decodeURIComponent(removal[1] ?? ''), removal[2] === 'delete' ? 'delete' : 'restore');
      }
      if (method === 'POST' && path === '/v1/staff') return (actor, body) => save(actor, null, body);
      const link = /^\/v1\/staff\/([^/]+)\/telegram-link$/.exec(path);
      if (method === 'POST' && link) {
        return (actor): TelegramLink => {
          guard(actor, find(decodeURIComponent(link[1] ?? '')).role);
          return { code: 'DEMO42', url: null, expires_at: ctx.iso(ctx.now() + 15 * 60_000) };
        };
      }
      const edit = /^\/v1\/staff\/([^/]+)$/.exec(path);
      if (method === 'POST' && edit) return (actor, body) => save(actor, decodeURIComponent(edit[1] ?? ''), body);
      return null;
    },
  };
}

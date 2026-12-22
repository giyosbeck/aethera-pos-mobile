import type { DeletedStaffListResponse, HttpResponse, PairResponse, PinResponse, StaffListResponse } from '../contract';
import { createEngine, DEMO_PAIRING_CODE, DEMO_PINS } from './engine';

/**
 * The demo restaurant follows the kassa's staff soft delete (contract «Staff soft delete»), so DEMO mode shows the same
 * flow: «Oʻchirish» signs the person out at once and refuses their PIN with `account_deleted`, the list hides them,
 * «Oʻchirilganlar» lists them, «Qayta tiklash» brings them back with their PIN; only the ladder above them may do it.
 */
function setup() {
  const engine = createEngine({ now: () => Date.parse('2026-12-20T12:00:00.000Z') });
  const get = (path: string, headers: Record<string, string>) => engine.handle({ method: 'GET', path, headers });
  // Like the app's `post`: an action without fields still sends `{}`.
  const post = (path: string, headers: Record<string, string>, body: unknown = {}) => engine.handle({ method: 'POST', path, headers, body });
  const device = () => (post('/v1/devices/pair', {}, { code: DEMO_PAIRING_CODE, name: 'Test', kind: 'phone' }).body as PairResponse).device_token;
  const login = (pin: string) => {
    const dev = device();
    const res = post('/v1/auth/pin', { 'X-Device': dev }, { pin });
    expect(res.status).toBe(200);
    return { 'X-Device': dev, Authorization: `Bearer ${(res.body as PinResponse).token}` };
  };
  return { get, post, device, login };
}
const code = (res: HttpResponse) => (res.body as { error: { code: string } }).error.code;
const ids = (res: HttpResponse) => (res.body as StaffListResponse).staff.map((s) => s.id);

describe('demo staff soft delete', () => {
  it('says so in health, so the app shows the feature in DEMO mode', () => {
    expect((setup().get('/v1/health', {}).body as { staff_delete?: boolean }).staff_delete).toBe(true);
  });

  it('signs a deleted waiter out at once and tells his PIN he is deleted', () => {
    const h = setup();
    const boss = h.login(DEMO_PINS.admin);
    const aziz = h.login(DEMO_PINS.waiter);
    expect(h.post('/v1/staff/stf-1/delete', boss).status).toBe(200);
    expect(h.get('/v1/tables', aziz).status).toBe(401);
    const again = h.post('/v1/auth/pin', { 'X-Device': h.device() }, { pin: DEMO_PINS.waiter });
    expect([again.status, code(again)]).toEqual([403, 'account_deleted']);
  });

  it('hides the deleted from the list, lists them under status=deleted, and restores them with their PIN', () => {
    const h = setup();
    const boss = h.login(DEMO_PINS.admin);
    h.post('/v1/staff/stf-1/delete', boss);
    expect(ids(h.get('/v1/staff', boss))).not.toContain('stf-1');
    const gone = h.get('/v1/staff?status=deleted', boss).body as DeletedStaffListResponse;
    expect(gone.staff.map((s) => [s.id, typeof s.deleted_at])).toEqual([['stf-1', 'string']]);
    const edit = h.post('/v1/staff/stf-1', boss, { name: 'Aziz', role: 'waiter', station: null, pin: '', active: true });
    expect([edit.status, code(edit)]).toEqual([409, 'staff_deleted']);

    expect(h.post('/v1/staff/stf-1/restore', boss).status).toBe(200);
    expect(ids(h.get('/v1/staff', boss))).toContain('stf-1');
    expect((h.get('/v1/staff?status=deleted', boss).body as DeletedStaffListResponse).staff).toEqual([]);
    h.login(DEMO_PINS.waiter);
  });

  it('lets only a higher role do it, and nobody themself', () => {
    const h = setup();
    const manager = h.login(DEMO_PINS.manager);
    const waiter = h.login(DEMO_PINS.waiter2);
    expect(h.post('/v1/staff/stf-1/delete', waiter).status).toBe(403);
    expect(h.post('/v1/staff/stf-4/delete', manager).status).toBe(403);
    expect(h.post('/v1/staff/stf-6/delete', manager).status).toBe(403);
    expect(h.post('/v1/staff/stf-1/delete', manager).status).toBe(200);
  });
});

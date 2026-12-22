import { AUDIT_ACTIONS, createHomeApi, parseAudit, parseBusinessDetail, parseNewRestaurant, restaurantCounts } from './cloud-home';
import type { HttpRequest, Staff } from './contract';
import type { Transport } from './http';
import type { RemoteSaved } from './remote';
import { allowedSegments, routeFor } from './route';
import { EMPTY, homeFirst, type Saved } from './session-store';

const cloud = (extra: Partial<RemoteSaved> = {}): RemoteSaved => ({
  token: 'cloud-token',
  expiresAt: null,
  deviceId: 'A'.repeat(43),
  user: { id: 'u1', name: 'Super', role: 'superadmin' },
  restaurants: [],
  restaurantId: null,
  ...extra,
});
const wifi = (staff: Staff, extra: Partial<Saved> = {}): Saved => ({
  ...EMPTY,
  server: { host: '192.168.1.5', port: 7070 },
  deviceToken: 'dev',
  staffToken: 'kassa',
  staff,
  ...extra,
});
const superadmin: Staff = { id: 'c1', name: 'Super', role: 'admin', cloud_role: 'superadmin' };
const owner: Staff = { id: 'c2', name: 'Akmal', role: 'admin', cloud_role: 'owner' };
const director: Staff = { id: 'k1', name: 'Direktor', role: 'admin' };
const waiter: Staff = { id: 'k2', name: 'Ali', role: 'waiter' };

describe('super admin / biznes egasi home (owner 2026-12-20: not the director hub)', () => {
  it('lands the cloud people on their home, remotely and on the Wi-Fi, until they open a restaurant', () => {
    expect(routeFor({ ...EMPTY, remote: cloud() })).toBe('home');
    expect(routeFor({ ...EMPTY, remote: cloud({ user: { id: 'u2', name: 'B', role: 'owner' } }) })).toBe('home');
    expect(routeFor(wifi(superadmin))).toBe('home');
    expect(routeFor(wifi(owner))).toBe('home');
    // «Restoranni ochish»: the kassa view (the hub, or the mode they picked there).
    expect(routeFor({ ...EMPTY, remote: cloud({ restaurantId: 'sin' }), staff: superadmin })).toBe('mode');
    expect(routeFor(wifi(superadmin, { opened: true }))).toBe('mode');
    expect(routeFor(wifi(owner, { opened: true, mode: 'waiter' }))).toBe('waiter');
  });

  it('leaves the director, manager, waiter and cook exactly where they were', () => {
    expect(routeFor(wifi(director))).toBe('mode');
    expect(routeFor(wifi({ ...director, role: 'manager' }))).toBe('mode');
    expect(routeFor(wifi(waiter, { mode: 'waiter' }))).toBe('waiter');
    expect(routeFor(wifi({ id: 'k3', name: 'Oshpaz', role: 'cook' }, { mode: 'kitchen' }))).toBe('kitchen');
    // `opened` never lifts a kassa person into the home either way.
    expect(routeFor(wifi(director, { opened: false }))).not.toBe('home');
  });

  it('keeps the kassa view out of the home tree, so opening a restaurant moves the screen', () => {
    expect(allowedSegments('home', true)).toEqual(expect.arrayContaining(['home', 'business', 'restaurant', 'signal']));
    expect(allowedSegments('mode')).not.toContain('restaurant');
    expect(allowedSegments('mode')).not.toContain('home');
  });

  it('lets the Wi-Fi home reach the cloud sign-in, but not a cloud home (its sign-in is done)', () => {
    expect(allowedSegments('home', false)).toEqual(expect.arrayContaining(['remote', 'settings']));
    // Staying on `remote` after a cloud sign-in would leave the person on a finished form.
    expect(allowedSegments('home', true)).not.toContain('remote');
    expect(allowedSegments('home', true)).not.toContain('settings');
  });
});

describe('cloud home answers', () => {
  it('reads a business with SQLite 0/1 flags and never keeps a phone', () => {
    const detail = parseBusinessDetail({
      business: { id: 'b1', name: 'Akmal aka', active: 1, created_at: '2026-12-20' },
      restaurants: [
        { id: 'r1', business_id: 'b1', name: 'Sinov', active: 1, agent_seen_at: null, online: true },
        { id: '../x', name: 'Bad id' },
      ],
      users: [
        { id: 'u9', name: 'Vali', role: 'manager', business_id: 'b1', restaurant_id: 'r1', restaurant_name: 'Sinov', tg_id: null, active: 0, phone: '900000199', pin_initial: 1, from_kassa: 1 },
      ],
    });
    expect(detail?.restaurants).toEqual([{ id: 'r1', name: 'Sinov', online: true }]);
    expect(detail?.accounts).toEqual([
      { id: 'u9', name: 'Vali', role: 'manager', businessId: 'b1', restaurantName: 'Sinov', fromKassa: true, telegram: false, active: false, pinInitial: true },
    ]);
    expect(JSON.stringify(detail)).not.toContain('900000199');
    expect(parseBusinessDetail({ restaurants: [] })).toBeNull();
  });

  it('shows a new agent key only when it has the cloud format', () => {
    const restaurant = { id: 'r2', name: 'Yangi', online: false };
    expect(parseNewRestaurant({ restaurant, agent_token: `agt_${'a'.repeat(43)}` })?.agentToken).toBe(`agt_${'a'.repeat(43)}`);
    expect(parseNewRestaurant({ restaurant, agent_token: 'not-a-key' })?.agentToken).toBeNull();
    expect(parseNewRestaurant({ agent_token: 'x' })).toBeNull();
  });

  it('reads the journal and leaves out phone-like details', () => {
    const rows = parseAudit({
      audit: [
        { id: 7, at: '2026-12-20T10:00:00Z', action: 'user.create', actor: 'Super', impersonator: null, details: '{"name":"Vali","phone":"998900000199"}' },
        { id: 6, at: '2026-12-20T09:00:00Z', action: 'login', actor: null, details: 'not json' },
        { at: '2026-12-20T08:00:00Z' },
      ],
    });
    expect(rows).toEqual([
      { id: '7', at: '2026-12-20T10:00:00Z', action: 'user.create', actor: 'Super', impersonator: null, details: ['Vali'] },
      { id: '6', at: '2026-12-20T09:00:00Z', action: 'login', actor: null, impersonator: null, details: [] },
    ]);
  });

  it('counts restaurants and the connected ones for a business card', () => {
    expect(restaurantCounts([{ id: 'a', name: 'A', online: true }, { id: 'b', name: 'B', online: false }])).toEqual({ total: 2, online: 1 });
  });
});

describe('every app start puts a cloud person on their home', () => {
  it('closes the restaurant a remote session (or an older version) left open', () => {
    const left: Saved = { ...EMPTY, remote: cloud({ restaurantId: 'sin' }), restaurant: 'Sinov', staff: superadmin, mode: 'waiter' };
    const next = homeFirst(left);
    expect(routeFor(next)).toBe('home');
    expect(next.remote?.token).toBe('cloud-token');
    expect(next.staff).toBeNull();
  });

  it('brings a Wi-Fi super admin / owner back home, and leaves kassa people as they were', () => {
    expect(routeFor(homeFirst(wifi(owner, { opened: true, mode: 'waiter' })))).toBe('home');
    const waiterSaved = wifi(waiter, { mode: 'waiter' });
    expect(homeFirst(waiterSaved)).toBe(waiterSaved);
    const directorSaved = wifi(director, { mode: 'kitchen' });
    expect(homeFirst(directorSaved)).toBe(directorSaved);
  });
});

describe('cloud home actions (OTA 22)', () => {
  it('calls the live /remote/v1 routes with JSON bodies and keeps a returned PIN only when it is digits', async () => {
    const sent: HttpRequest[] = [];
    const transport: Transport = async (req) => {
      sent.push(req);
      if (req.path.endsWith('/pin-reset')) return { status: 200, body: { ok: true, initial_pin: '604213' } };
      if (req.path.endsWith('/phone')) return { status: 200, body: { ok: true, initial_pin: null } };
      if (req.path.endsWith('/restaurants')) return { status: 200, body: { restaurant: { id: 'r9', name: 'Yangi', online: false }, agent_token: 'oops' } };
      return { status: 200, body: { ok: true } };
    };
    const api = createHomeApi(transport);
    expect(await api.pinReset('u1')).toBe('604213');
    expect(await api.setPhone('u1', '900000199')).toBeNull();
    await api.setActive('u1', false);
    await api.changeMyPin('1111', '246813');
    // A key that is not the cloud's format is never shown as one.
    expect((await api.addRestaurant('b1', ' Yangi ')).agentToken).toBeNull();
    expect(sent.map((r) => [r.method, r.path, r.body])).toEqual([
      ['POST', '/users/u1/pin-reset', {}],
      ['POST', '/users/u1/phone', { phone: '900000199' }],
      ['POST', '/users/u1/active', { active: false }],
      ['POST', '/me/pin', { old_pin: '1111', new_pin: '246813' }],
      ['POST', '/businesses/b1/restaurants', { name: 'Yangi' }],
    ]);
  });

  it('labels every journal action the cloud writes today', () => {
    for (const action of ['login', 'remote.login', 'user.create', 'pin.reset', 'remote.write', 'staff.mirror']) {
      expect(AUDIT_ACTIONS).toHaveProperty([action]);
    }
  });
});

import { createApi } from './api';
import { authActionOf } from './auth-errors';
import type { Staff } from './contract';
import { endpointOf, isRemote, scopeOf } from './endpoint';
import { ApiError, createHttpTransport } from './http';
import { photoSource } from './menu-photo';
import { parseRemoteManifest, remoteGifSource } from './remote-clip';
import { base64url, isDeviceId, parseLogin, parseRemoteStaff, parseRestaurants, REMOTE_BASE, restaurantTransport, type RemoteSaved } from './remote';
import { allowedSegments, routeFor } from './route';
import { EMPTY, type Saved } from './session-store';
import { isCloudClip } from './signal';

const DEVICE = 'A'.repeat(43);
const remote = (extra: Partial<RemoteSaved> = {}): RemoteSaved => ({
  token: 'cloud-token',
  expiresAt: null,
  deviceId: DEVICE,
  user: { id: 'u1', name: 'Owner', role: 'superadmin' },
  restaurants: [
    { id: 'sin', name: 'Sinov', online: true },
    { id: 'nam', name: 'Namuna', online: false },
  ],
  restaurantId: 'sin',
  ...extra,
});
const director: Staff = { id: 'cloud-1', name: 'Owner', role: 'admin' };
const lanSaved: Saved = { ...EMPTY, server: { host: '192.168.1.5', port: 7070 }, deviceToken: 'dev', staffToken: 'kassa', staff: director };

type Seen = { url: string; method: string; headers: Record<string, string> };
const seen: Seen[] = [];
beforeEach(() => {
  seen.length = 0;
  global.fetch = jest.fn(async (url: string, init: { method: string; headers: Record<string, string> }) => {
    seen.push({ url, method: init.method, headers: init.headers });
    return { status: 200, text: async () => '{"tables":[]}' };
  }) as unknown as typeof fetch;
});

describe('one transport switch for every screen', () => {
  it('sends a remote restaurant to the cloud relay, a LAN session to the kassa, the demo nowhere', () => {
    expect(endpointOf({ ...EMPTY, demo: true })).toEqual({ kind: 'demo' });
    expect(endpointOf(lanSaved)).toEqual({ kind: 'lan', base: 'http://192.168.1.5:7070' });
    expect(endpointOf({ ...EMPTY, remote: remote() })).toEqual({
      kind: 'remote',
      base: `${REMOTE_BASE}/r/sin`,
      headers: { Authorization: 'Bearer cloud-token', 'X-Remote-Device': DEVICE },
    });
  });

  it('talks to no kassa while the picker is open, even if an old LAN address is still around', () => {
    // A remote session never falls back to a LAN kassa: that would mix two restaurants' answers.
    expect(endpointOf({ ...lanSaved, remote: remote({ restaurantId: null }) })).toEqual({ kind: 'none' });
    expect(isRemote({ remote: remote({ restaurantId: null }) })).toBe(false);
    expect(isRemote({ remote: remote() })).toBe(true);
  });

  it('keeps the existing api unchanged: /v1/tables goes to …/r/<rid>/v1/tables with the cloud headers and no X-Device', async () => {
    const api = createApi(restaurantTransport(remote(), 'sin'), {});
    await api.tables();
    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).toBe('https://pos.aethera.uz/remote/v1/r/sin/v1/tables');
    expect(seen[0]!.headers['Authorization']).toBe('Bearer cloud-token');
    expect(seen[0]!.headers['X-Remote-Device']).toBe(DEVICE);
    // The kassa's own credentials must never leave the LAN.
    expect(seen[0]!.headers['X-Device']).toBeUndefined();
  });

  it('lets a per-call header win over a fixed one, so the LAN client is byte-for-byte what it was', async () => {
    await createApi(createHttpTransport('http://k:7070', 1000, {}), { device: 'dev', token: 'kassa' }).tables();
    expect(seen[0]!.url).toBe('http://k:7070/v1/tables');
    expect(seen[0]!.headers).toEqual({ Accept: 'application/json', 'X-Device': 'dev', Authorization: 'Bearer kassa' });
  });

  it('drops the cache when the restaurant changes (scope), not only when the pairing does', () => {
    const a = scopeOf({ deviceToken: null, remote: remote({ restaurantId: 'sin' }) });
    const b = scopeOf({ deviceToken: null, remote: remote({ restaurantId: 'nam' }) });
    expect(a).not.toBe(b);
    expect(scopeOf(lanSaved)).toBe('dev');
  });

  it('loads dish photos through the relay with the cloud headers', () => {
    expect(photoSource({ id: 'mi-osh', image: '/v1/menu/items/mi-osh/image?v=1' }, { ...EMPTY, remote: remote() })).toEqual({
      uri: 'https://pos.aethera.uz/remote/v1/r/sin/v1/menu/items/mi-osh/image?v=1',
      headers: { Authorization: 'Bearer cloud-token', 'X-Remote-Device': DEVICE },
    });
    // A full URL would carry the cloud token to another host: still no photo.
    expect(photoSource({ id: 'x', image: 'https://evil.example/x.jpg' }, { ...EMPTY, remote: remote() })).toBeNull();
    // A kassa path that climbs out of /r/<rid> would send the cloud token to another cloud route.
    expect(photoSource({ id: 'x', image: '/v1/menu/items/../../../logout' }, { ...EMPTY, remote: remote() })).toBeNull();
    expect(photoSource({ id: 'x', image: '/v1/menu/items/x/image?v=%2e%2e' }, { ...EMPTY, remote: remote() })).toBeNull();
  });
});

describe('remote session routes and errors', () => {
  it('opens the home until a restaurant is open, then the director hub; switching stays reachable', () => {
    expect(routeFor({ ...EMPTY, remote: remote({ restaurantId: null }) })).toBe('home');
    expect(routeFor({ ...EMPTY, remote: remote(), staff: null })).toBe('home');
    expect(routeFor({ ...EMPTY, remote: remote(), staff: director })).toBe('mode');
    expect(routeFor({ ...EMPTY, remote: remote(), staff: director, mode: 'waiter' })).toBe('waiter');
    expect(allowedSegments('mode')).toContain('restaurants');
    expect(allowedSegments('connect')).toContain('remote');
  });

  it('ends only the remote session on the cloud 401, never sends a remote person to the PIN pad', () => {
    const saved = { ...EMPTY, remote: remote(), staff: director };
    expect(authActionOf(new ApiError(401, { error: { code: 'remote_session', message: 'x' } }), saved)).toBe('remoteSignout');
    // The kassa's own refusals arrive as 502 / 403: an error on the screen, the person stays signed in.
    expect(authActionOf(new ApiError(502, { error: { code: 'restaurant_error', message: 'x' } }), saved)).toBeNull();
    expect(authActionOf(new ApiError(403, { error: { code: 'pin_change_required', message: 'x' } }), saved)).toBeNull();
    expect(authActionOf(new ApiError(403, { error: { code: 'remote_refused', message: 'x' } }), saved)).toBeNull();
  });
});

describe('cloud answers', () => {
  it('tells a trusted phone (200) from a new one that needs the Telegram code (202)', () => {
    expect(parseLogin({ otp_required: true, challenge: 'ch1', expires_at: '2026-12-20T10:05:00Z' })).toEqual({ kind: 'otp', challenge: 'ch1' });
    const ok = parseLogin({ token: 't', expires_at: 'x', user: { id: 'u', name: 'N', role: 'owner' }, restaurants: [{ id: 'q', name: 'Q', online: true }] });
    expect(ok).toEqual({ kind: 'session', session: { token: 't', expiresAt: 'x', user: { id: 'u', name: 'N', role: 'owner' }, restaurants: [{ id: 'q', name: 'Q', online: true }] } });
    // A waiter's account is never a remote user, even if a buggy answer carried a token.
    expect(parseLogin({ token: 't', user: { id: 'u', name: 'N', role: 'waiter' } })).toBeNull();
  });

  it('keeps offline restaurants (greyed) and drops rows whose id could break the relay path', () => {
    expect(parseRestaurants([{ id: 'q', name: 'Q' }, { id: '../x', name: 'X', online: true }, { id: 'e', name: 'E', online: true }])).toEqual([
      { id: 'q', name: 'Q', online: false },
      { id: 'e', name: 'E', online: true },
    ]);
  });

  it('reads the kassa session as the signed-in staff', () => {
    expect(parseRemoteStaff({ staff: { id: 's', name: 'Owner', role: 'admin', cloud_role: 'superadmin' } })).toEqual({ id: 's', name: 'Owner', role: 'admin' });
    expect(parseRemoteStaff({ staff: { id: 's' } })).toBeNull();
  });

  it('makes the 43-character base64url device id the contract asks for', () => {
    expect(base64url(new Uint8Array([0xfb, 0xff]))).toBe('-_8');
    expect(base64url(new Uint8Array([0x4d, 0x61, 0x6e]))).toBe('TWFu');
    const id = base64url(new Uint8Array(32).fill(7));
    expect(id).toHaveLength(43);
    expect(isDeviceId(id)).toBe(true);
    expect(isDeviceId('short')).toBe(false);
  });
});

describe('camera GIFs through the cloud', () => {
  it('reads the relayed series and keeps only plain GIF names (they go into the file request)', () => {
    const m = parseRemoteManifest({
      table: '05-1', seated_at: '2026-12-20T10:00:00Z', signal_at: null, status: 'open', closed_kind: null, closed_reason: null, dalil: null,
      gifs: [
        { wait_s: 180, wait: '3:00', gif: 'cam-0180.gif', gif_s: 15, covered_s: 210, from_s: -30, speed: '14x' },
        { wait_s: 240, gif: '../../me.gif' },
        { wait_s: 300, gif: 'cam-0300.json' },
      ],
    });
    expect(m?.status).toBe('open');
    expect(m?.gifs.map((g) => g.gif)).toEqual(['cam-0180.gif']);
    expect(parseRemoteManifest(null)).toBeNull();
  });

  it('reads the cloud relay body as pos-cloud sends it (no "version" key, thumbs beside the GIFs)', () => {
    // Shape copied from the local proof stack's GET …/alerts/<id>?date=DAY (2026-12-20); names shortened.
    const m = parseRemoteManifest({
      table: 'Stol 14-1', seated_at: '2026-12-20T13:31:05+05:00', signal_at: '2026-12-20T13:34:05+05:00', status: 'closed',
      closed_kind: 'served', closed_reason: 'ofitsiant keldi (4:42)', dalil: 'tashrif',
      gifs: [
        { wait_s: 180, wait: '3:00', at: '2026-12-20T13:34:05+05:00', gif: 'ch14-0180.gif', thumb: 'ch14-0180.jpg', speed: '14x', gif_s: 15, covered_s: 210, from_s: -30 },
        { wait_s: 240, wait: '4:00', at: '2026-12-20T13:35:05+05:00', gif: 'ch14-0240.gif', thumb: null, speed: '18x', gif_s: 15, covered_s: 270, from_s: -30 },
      ],
    });
    expect(m?.status).toBe('closed');
    expect(m?.closed_reason).toBe('ofitsiant keldi (4:42)');
    expect(m?.gifs.map((g) => g.gif)).toEqual(['ch14-0180.gif', 'ch14-0240.gif']);
  });

  it('opens a remote alert whose clip_url is the cloud marker; a LAN link is never mistaken for it', () => {
    expect(isCloudClip('cloud')).toBe(true);
    expect(isCloudClip(null)).toBe(false);
    expect(isCloudClip('http://192.168.1.9:8090/klip/2026-12-20/cam-oxirgi.gif?k=x')).toBe(false);
  });

  it('asks the cloud for the file by alert id with the session headers, never the LAN clip_url', () => {
    expect(remoteGifSource(remote(), 'sin', 'a-1', '2026-12-20', 'cam-0180.gif')).toEqual({
      uri: 'https://pos.aethera.uz/remote/v1/r/sin/alerts/a-1/file?date=2026-12-20&name=cam-0180.gif',
      headers: { Authorization: 'Bearer cloud-token', 'X-Remote-Device': DEVICE },
    });
    expect(remoteGifSource(remote(), 'sin', 'a-1', 'x', 'cam-0180.gif')).toBeNull();
  });
});

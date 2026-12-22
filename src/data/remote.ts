import type { Role, Staff } from './contract';
import { call, createHttpTransport, type Transport } from './http';

/**
 * Remote sign-in (owner 2026-12-20: «Super admin … lyuboy joydan turib ishlata olishim kerak»): the super admin (every
 * restaurant) and a biznes egasi (only his) use the app from anywhere through pos-cloud; everyone else stays on the
 * restaurant LAN. Contract: side-session notes `remote-superadmin-contract.md` (pos-cloud owns it).
 *
 * app → `https://pos.aethera.uz/remote/v1` → the restaurant's agent (WS relay) → the kassa, which treats the person as
 * its synced `cloud_role` identity. Every call after login carries `Authorization: Bearer <token>` and
 * `X-Remote-Device: <device id>`; never `X-Device` or a kassa token.
 */
const PROD_BASE = 'https://pos.aethera.uz/remote/v1';

/** A dev build may point at a local proof stack (`EXPO_PUBLIC_REMOTE_BASE`); a release bundle (OTA) never does. */
export const REMOTE_BASE: string = (__DEV__ && process.env.EXPO_PUBLIC_REMOTE_BASE) || PROD_BASE;

/** Over the internet and a relay to the kassa: a little above the cloud's own 504 `restaurant_timeout`. */
export const REMOTE_TIMEOUT_MS = 15_000;

export type RemoteRole = 'superadmin' | 'owner';
export type RemoteUser = { id: string; name: string; role: RemoteRole };
export type RemoteRestaurant = { id: string; name: string; online: boolean };
export type RemoteSession = { token: string; expiresAt: string | null; user: RemoteUser; restaurants: RemoteRestaurant[] };

/** What the phone keeps of a remote session: the session, this phone's device id, the restaurant in use (null = picker). */
export type RemoteSaved = RemoteSession & { deviceId: string; restaurantId: string | null };

/** Login answered 200 (this phone is trusted) or 202 (a new phone: a 6-digit code went to the person's Telegram). */
export type LoginOutcome = { kind: 'session'; session: RemoteSession } | { kind: 'otp'; challenge: string };

const text = (value: unknown, max = 200): string | null =>
  typeof value === 'string' && value.trim() !== '' && value.length <= max ? value : null;

const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

/** The cloud answered something this app cannot read: shown as a plain error, never half-used. */
export class RemoteAnswerError extends Error {
  constructor(what: string) {
    super(`remote: unexpected answer (${what})`);
    this.name = 'RemoteAnswerError';
  }
}

export function parseUser(raw: unknown): RemoteUser | null {
  const u = record(raw);
  const id = text(u?.['id'], 100);
  const name = text(u?.['name']);
  const role = u?.['role'];
  if (!id || !name || (role !== 'superadmin' && role !== 'owner')) return null;
  return { id, name, role };
}

/** Restaurants the person may open; a row this app cannot read is left out, `online` absent = offline (greyed). */
export function parseRestaurants(raw: unknown): RemoteRestaurant[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((row): RemoteRestaurant[] => {
    const r = record(row);
    const id = text(r?.['id'], 64);
    const name = text(r?.['name']);
    return id && name && /^[\w-]{1,64}$/.test(id) ? [{ id, name, online: r?.['online'] === true }] : [];
  });
}

export function parseSession(raw: unknown): RemoteSession | null {
  const s = record(raw);
  const token = text(s?.['token'], 4096);
  const user = parseUser(s?.['user']);
  if (!token || !user) return null;
  return { token, expiresAt: text(s?.['expires_at'], 40), user, restaurants: parseRestaurants(s?.['restaurants']) };
}

export function parseLogin(raw: unknown): LoginOutcome | null {
  const body = record(raw);
  if (body?.['otp_required'] === true) {
    const challenge = text(body['challenge'], 4096);
    return challenge ? { kind: 'otp', challenge } : null;
  }
  const session = parseSession(raw);
  return session ? { kind: 'session', session } : null;
}

/**
 * `GET …/r/<rid>/v1/session` → the person as this kassa sees them (role `admin` = the director's screens). The badge
 * («Super admin» / «Biznes egasi») comes from the cloud user, not from here.
 */
export function parseRemoteStaff(raw: unknown): Staff | null {
  const staff = record(record(raw)?.['staff']);
  const id = text(staff?.['id'], 100);
  const name = text(staff?.['name']);
  const role = text(staff?.['role'], 40);
  return id && name && role ? { id, name, role: role as Role } : null;
}

/** The two headers of every call after login. */
export const remoteHeaders = (remote: Pick<RemoteSaved, 'token' | 'deviceId'>): Record<string, string> => ({
  Authorization: `Bearer ${remote.token}`,
  'X-Remote-Device': remote.deviceId,
});

/** The kassa base for the app's existing api: `/v1/tables` → `…/remote/v1/r/<rid>/v1/tables`. */
export const restaurantBase = (restaurantId: string) => `${REMOTE_BASE}/r/${encodeURIComponent(restaurantId)}`;

/** The cloud itself: no headers for login / OTP, the session's two after that. */
export const cloudTransport = (remote: Pick<RemoteSaved, 'token' | 'deviceId'> | null): Transport =>
  createHttpTransport(REMOTE_BASE, REMOTE_TIMEOUT_MS, remote ? remoteHeaders(remote) : {});

/** One restaurant through the relay, with the session's headers. */
export const restaurantTransport = (remote: Pick<RemoteSaved, 'token' | 'deviceId'>, restaurantId: string): Transport =>
  createHttpTransport(restaurantBase(restaurantId), REMOTE_TIMEOUT_MS, remoteHeaders(remote));

const must = <T>(value: T | null, what: string): T => {
  if (value === null) throw new RemoteAnswerError(what);
  return value;
};

/** The cloud's own routes (login, OTP, the restaurant list, logout); kassa routes go through `restaurantTransport`. */
export function createRemoteApi(transport: Transport) {
  return {
    /** `phone` as `normalizePhone` gives it (9 digits); the PIN is sent as typed (the cloud says when it is too short). */
    login: async (phone: string, pin: string, device: { id: string; name: string }) =>
      must(parseLogin(await call<unknown>(transport, {}, 'POST', '/login', { phone, pin, device_id: device.id, device_name: device.name })), 'login'),
    otp: async (challenge: string, code: string, deviceId: string) =>
      must(parseSession(await call<unknown>(transport, {}, 'POST', '/login/otp', { challenge, code, device_id: deviceId })), 'otp'),
    /** Live `online` dots for the picker. */
    me: async () => {
      const body = record(await call<unknown>(transport, {}, 'GET', '/me'));
      return { user: must(parseUser(body?.['user']), 'me'), restaurants: parseRestaurants(body?.['restaurants']) };
    },
    /** Contract [14:10]: every POST carries a JSON body, `{}` here. */
    logout: () => call<unknown>(transport, {}, 'POST', '/logout', {}),
    /** `GET /v1/session` on a restaurant transport: who this person is in that kassa. */
    staff: async () => must(parseRemoteStaff(await call<unknown>(transport, {}, 'GET', '/v1/session')), 'session'),
  };
}

const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** base64url without padding (32 bytes → 43 characters), the device id's format in the contract. */
export function base64url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    const n = (a << 16) | (b << 8) | c;
    out += B64URL[(n >> 18) & 63]! + B64URL[(n >> 12) & 63]!;
    if (i + 1 < bytes.length) out += B64URL[(n >> 6) & 63]!;
    if (i + 2 < bytes.length) out += B64URL[n & 63]!;
  }
  return out;
}

export const isDeviceId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);

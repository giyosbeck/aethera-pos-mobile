import { call, type Transport } from './http';
import { parseAccounts, type RemoteAccount } from './remote-accounts';

/**
 * The super admin's and the biznes egasi's own home (owner 2026-12-20: «super admin boʻlsam, menga xodimlarda nima
 * qizigʻi bor?»): the same tree as the Telegram Mini App (pos-cloud web/app.js — businesses → business → restaurant),
 * read from the cloud's `/remote/v1` routes, which share the Mini App's handlers and role rules. Restaurant-level lists
 * (waiters, directors, managers, camera) come from that restaurant's kassa instead, so they work on the LAN too.
 * Phones never come into the app's state from here (parseAccount drops them; audit details that look like one too).
 */

export type HomeRestaurant = { id: string; name: string; online: boolean };
export type BusinessDetail = { id: string; name: string; restaurants: HomeRestaurant[]; accounts: RemoteAccount[] };
/** A new restaurant: its agent key comes back ONCE (only its hash stays in the cloud) and is never stored or logged. */
export type NewRestaurant = { restaurant: HomeRestaurant; agentToken: string | null };
export type AuditRow = { id: string; action: string; at: string; actor: string | null; impersonator: string | null; details: string[] };

const ID = /^[\w-]{1,64}$/;
/** The cloud's agent key format (`agt_` + 43 base64url characters). */
const AGENT_TOKEN = /^agt_[\w-]{43}$/;
/** An audit detail is shown only when short and not phone-like (seven digits in a row). */
const PHONE_LIKE = /\d{7}/;

const record = (raw: unknown): Record<string, unknown> | null =>
  raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
const text = (raw: unknown, max = 120): string | null => (typeof raw === 'string' && raw.trim() !== '' && raw.length <= max ? raw : null);

export function parseRestaurant(raw: unknown): HomeRestaurant | null {
  const r = record(raw);
  const id = text(r?.['id'], 64);
  const name = text(r?.['name']);
  return r && id && ID.test(id) && name ? { id, name, online: r['online'] === true } : null;
}

/** `GET /remote/v1/businesses/:id` → `{ business, restaurants, users }`. */
export function parseBusinessDetail(raw: unknown): BusinessDetail | null {
  const body = record(raw);
  const b = record(body?.['business']);
  const id = text(b?.['id'], 64);
  const name = text(b?.['name']);
  if (!body || !id || !ID.test(id) || !name) return null;
  const restaurants = (Array.isArray(body['restaurants']) ? body['restaurants'] : []).flatMap((r) => parseRestaurant(r) ?? []);
  return { id, name, restaurants, accounts: parseAccounts({ users: body['users'] }) };
}

/** `POST /remote/v1/businesses/:id/restaurants` → `{ restaurant, agent_token }`. */
export function parseNewRestaurant(raw: unknown): NewRestaurant | null {
  const body = record(raw);
  const restaurant = parseRestaurant(body?.['restaurant']);
  if (!restaurant) return null;
  const token = text(body?.['agent_token'], 60);
  return { restaurant, agentToken: token && AGENT_TOKEN.test(token) ? token : null };
}

/** `{ details }` is the cloud's JSON text: its short string values, phone-like ones left out. */
function detailsOf(raw: unknown): string[] {
  if (typeof raw !== 'string' || raw.length > 2000) return [];
  try {
    const parsed = record(JSON.parse(raw));
    if (!parsed) return [];
    return Object.values(parsed).flatMap((v) => (typeof v === 'string' && v.trim() !== '' && v.length < 60 && !PHONE_LIKE.test(v) ? [v] : []));
  } catch {
    return [];
  }
}

/** `GET /remote/v1/audit` → `{ audit: [...] }` (newest first, the last 100). */
export function parseAudit(raw: unknown): AuditRow[] {
  const list = record(raw)?.['audit'];
  if (!Array.isArray(list)) return [];
  return list.flatMap((item): AuditRow[] => {
    const a = record(item);
    const action = text(a?.['action'], 60);
    const at = text(a?.['at'], 40);
    if (!a || !action || !at) return [];
    return [{ id: String(a['id'] ?? `${at}-${action}`), action, at, actor: text(a['actor']), impersonator: text(a['impersonator']), details: detailsOf(a['details']) }];
  });
}

/** `initial_pin` of a PIN reset: shown once to the super admin, never kept. */
const pinOf = (raw: unknown): string | null => {
  const pin = text(record(raw)?.['initial_pin'], 8);
  return pin && /^\d{4,8}$/.test(pin) ? pin : null;
};

const path = (id: string) => encodeURIComponent(id);

/** On the cloud transport (`cloudTransport(remote)`). Every POST carries a JSON body (contract [14:10]). */
export function createHomeApi(transport: Transport) {
  return {
    business: async (businessId: string) => {
      const detail = parseBusinessDetail(await call<unknown>(transport, {}, 'GET', `/businesses/${path(businessId)}`));
      if (!detail) throw new Error('The cloud answered without the business');
      return detail;
    },
    addRestaurant: async (businessId: string, name: string) => {
      const made = parseNewRestaurant(await call<unknown>(transport, {}, 'POST', `/businesses/${path(businessId)}/restaurants`, { name: name.trim() }));
      if (!made) throw new Error('The cloud answered without the restaurant');
      return made;
    },
    setActive: (accountId: string, active: boolean) => call<unknown>(transport, {}, 'POST', `/users/${path(accountId)}/active`, { active }),
    pinReset: async (accountId: string) => pinOf(await call<unknown>(transport, {}, 'POST', `/users/${path(accountId)}/pin-reset`, {})),
    /** The sign-in phone (as typed; the cloud normalises it). An owner's first phone also gives his random first PIN. */
    setPhone: async (accountId: string, phone: string) => pinOf(await call<unknown>(transport, {}, 'POST', `/users/${path(accountId)}/phone`, { phone })),
    /** One PIN for every restaurant (it reaches each kassa through its agent). */
    changeMyPin: (oldPin: string, newPin: string) => call<unknown>(transport, {}, 'POST', '/me/pin', { old_pin: oldPin, new_pin: newPin }),
    audit: async () => parseAudit(await call<unknown>(transport, {}, 'GET', '/audit')),
  };
}

/** The journal's action names (pos-cloud audit `action`) → dictionary keys; an unknown one is shown as it is. */
export const AUDIT_ACTIONS = {
  login: 'audit.login',
  'remote.login': 'audit.remoteLogin',
  'business.create': 'audit.businessCreate',
  'restaurant.create': 'audit.restaurantCreate',
  'restaurant.agent_token': 'audit.agentToken',
  'user.create': 'audit.userCreate',
  'user.invite': 'audit.userInvite',
  'user.activate': 'audit.userActivate',
  'user.deactivate': 'audit.userDeactivate',
  'user.phone': 'audit.userPhone',
  'pin.reset': 'audit.pinReset',
  'pin.change': 'audit.pinChange',
  'waiter.create': 'audit.waiterCreate',
  'remote.write': 'audit.remoteWrite',
  'remote.write_done': 'audit.remoteWriteDone',
  'remote.locked': 'audit.remoteLocked',
  'impersonate.start': 'audit.impersonateStart',
  'impersonate.stop': 'audit.impersonateStop',
  'pin.change_kassa': 'audit.pinChangeKassa',
  'staff.mirror': 'audit.staffMirror',
  'remote.otp_sent': 'audit.otpSent',
  'remote.device_trusted': 'audit.deviceTrusted',
  'nfc.mint': 'audit.nfcMint',
  'nfc.revoke': 'audit.nfcRevoke',
} as const;

/** «3 ta restoran · 1 ta ulangan» for a business card. */
export const restaurantCounts = (restaurants: readonly HomeRestaurant[]) => ({
  total: restaurants.length,
  online: restaurants.filter((r) => r.online).length,
});

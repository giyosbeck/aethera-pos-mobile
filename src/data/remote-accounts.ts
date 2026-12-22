import { call, type Transport } from './http';

/**
 * The registration chain from the phone app (owner 2026-12-20): the super admin makes a business and adds its owner
 * (name + phone) through pos-cloud; the owner adds directors and managers on his kassa (Xodimlar, relayed); a manager
 * adds waiters there. These are the cloud's routes for the first step (`/remote/v1/businesses`, `/remote/v1/users`).
 * Phones never come back into the app's state from here: the list shows names, Telegram and PIN state only.
 */

export type RemoteBusiness = { id: string; name: string; active: boolean; restaurants: { id: string; name: string; online: boolean }[] };
export type RemoteAccount = {
  id: string;
  name: string;
  role: 'owner' | 'director' | 'manager';
  businessId: string | null;
  /** A director's or manager's restaurant (null for an owner). */
  restaurantName: string | null;
  /** Came from a kassa's Xodimlar (the kassa manages him; the cloud only mirrors). */
  fromKassa: boolean;
  /** Joined the Aethera POS bot (needed for the remote sign-in code). */
  telegram: boolean;
  active: boolean;
  /** Still on the first PIN he was given (remote sign-in refuses it until he sets his own). */
  pinInitial: boolean;
};
/** A new owner: his first PIN, shown ONCE to the super admin (never stored here), and his Telegram invite. */
export type NewAccount = { account: RemoteAccount; initialPin: string | null; inviteLink: string | null };

const ID = /^[\w-]{1,64}$/;
const ROLES = new Set(['owner', 'director', 'manager']);
/** Only the bot's own Mini App invite (`https://t.me/<bot>/<app>?startapp=<code>`, pos-cloud) is offered for sharing. */
const INVITE = /^https:\/\/t\.me\/\w{5,32}(\/\w{1,64})?(\?[\w=&%.-]{1,200})?$/;

const record = (raw: unknown): Record<string, unknown> | null =>
  raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
const text = (raw: unknown, max = 120): string | null => (typeof raw === 'string' && raw.trim() !== '' && raw.length <= max ? raw : null);
const flag = (raw: unknown): boolean => raw === true || raw === 1;

export function parseBusinesses(raw: unknown): RemoteBusiness[] {
  const list = record(raw)?.['businesses'];
  if (!Array.isArray(list)) return [];
  return list.flatMap((item): RemoteBusiness[] => {
    const b = record(item);
    const id = text(b?.['id'], 64);
    const name = text(b?.['name']);
    if (!b || !id || !ID.test(id) || !name) return [];
    const restaurants = (Array.isArray(b['restaurants']) ? b['restaurants'] : []).flatMap((r) => {
      const x = record(r);
      const rid = text(x?.['id'], 64);
      const rname = text(x?.['name']);
      return x && rid && rname ? [{ id: rid, name: rname, online: x['online'] === true }] : [];
    });
    return [{ id, name, active: b['active'] !== false && b['active'] !== 0, restaurants }];
  });
}

/** One account; `phone` and anything else the cloud adds are dropped here on purpose. */
export function parseAccount(raw: unknown): RemoteAccount | null {
  const u = record(raw);
  const id = text(u?.['id'], 64);
  const name = text(u?.['name']);
  const role = text(u?.['role'], 20);
  if (!u || !id || !ID.test(id) || !name || !role || !ROLES.has(role)) return null;
  return {
    id,
    name,
    role: role as RemoteAccount['role'],
    businessId: text(u['business_id'], 64),
    restaurantName: text(u['restaurant_name']),
    fromKassa: flag(u['from_kassa']),
    telegram: u['tg_id'] !== null && u['tg_id'] !== undefined,
    active: u['active'] !== false && u['active'] !== 0,
    pinInitial: flag(u['pin_initial']),
  };
}

export function parseAccounts(raw: unknown): RemoteAccount[] {
  const list = record(raw)?.['users'];
  return Array.isArray(list) ? list.flatMap((u) => parseAccount(u) ?? []) : [];
}

/** `POST /remote/v1/users` → `{ user, invite_link, pin, initial_pin }`. */
export function parseNewAccount(raw: unknown): NewAccount | null {
  const body = record(raw);
  const account = parseAccount(body?.['user']);
  if (!account) return null;
  const pin = text(body?.['initial_pin'], 8);
  const link = text(body?.['invite_link'], 220);
  return { account, initialPin: pin && /^\d{4,8}$/.test(pin) ? pin : null, inviteLink: link && INVITE.test(link) ? link : null };
}

/** `POST /remote/v1/users/:id/invite` → `{ invite_link }`. */
export const parseInvite = (raw: unknown): string | null => {
  const link = text(record(raw)?.['invite_link'], 220);
  return link && INVITE.test(link) ? link : null;
};

/** On the cloud transport (`cloudTransport(remote)`): the session's headers are already on it. */
export function createAccountsApi(transport: Transport) {
  return {
    businesses: async () => parseBusinesses(await call<unknown>(transport, {}, 'GET', '/businesses')),
    addBusiness: (name: string) => call<unknown>(transport, {}, 'POST', '/businesses', { name: name.trim() }),
    accounts: async () => parseAccounts(await call<unknown>(transport, {}, 'GET', '/users')),
    /** `phone` as typed: the cloud normalises and checks it (`phone_invalid`, `phone_taken`). */
    addOwner: async (businessId: string, name: string, phone: string): Promise<NewAccount> => {
      const created = parseNewAccount(await call<unknown>(transport, {}, 'POST', '/users', { business_id: businessId, name: name.trim(), phone }));
      if (!created) throw new Error('The cloud answered without the new account');
      return created;
    },
    invite: async (accountId: string) => parseInvite(await call<unknown>(transport, {}, 'POST', `/users/${encodeURIComponent(accountId)}/invite`, {})),
  };
}

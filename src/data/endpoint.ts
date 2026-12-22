import { baseUrlOf } from './connect-link';
import { REMOTE_BASE, remoteHeaders, restaurantBase } from './remote';
import type { Saved } from './session-store';

/**
 * Where the app's kassa api goes — the one switch every screen sits on: the in-app demo, the kassa on the restaurant
 * Wi-Fi (its `X-Device` + staff token, added per call), or a restaurant through pos-cloud (the remote session's two
 * headers on every request, no kassa credentials). `none`: nothing to talk to yet (signed out, or the picker).
 */
export type Endpoint =
  | { kind: 'demo' }
  | { kind: 'lan'; base: string }
  | { kind: 'remote'; base: string; headers: Record<string, string> }
  | { kind: 'none' };

export function endpointOf(saved: Pick<Saved, 'demo' | 'server' | 'remote'>): Endpoint {
  if (saved.demo) return { kind: 'demo' };
  if (saved.remote) {
    const { restaurantId } = saved.remote;
    return restaurantId ? { kind: 'remote', base: restaurantBase(restaurantId), headers: remoteHeaders(saved.remote) } : { kind: 'none' };
  }
  return saved.server ? { kind: 'lan', base: baseUrlOf(saved.server) } : { kind: 'none' };
}

/**
 * What cached answers belong to: one pairing, or one restaurant of a remote session. A change drops the cache and asks
 * every probe again (restaurant A's tables or its «no Zakupka» must never show under B).
 */
export function scopeOf(saved: Pick<Saved, 'deviceToken' | 'remote'>): string | null {
  if (saved.remote) return `remote:${saved.remote.restaurantId ?? ''}`;
  return saved.deviceToken;
}

/** Signed in through the cloud with a restaurant open: the kassa screens work, LAN-only actions are hidden. */
export const isRemote = (saved: Pick<Saved, 'remote'>): boolean => Boolean(saved.remote?.restaurantId);

/** For the settings line: which server this phone talks to. */
export const remoteHost = () => REMOTE_BASE.replace(/^https?:\/\//, '').split('/')[0] ?? REMOTE_BASE;

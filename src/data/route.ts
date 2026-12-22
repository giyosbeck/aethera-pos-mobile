import type { Saved } from './session-store';

export type Target = 'connect' | 'login' | 'mode' | 'waiter' | 'kitchen' | 'menu' | 'restaurants' | 'home';

/**
 * The screen a session belongs on: not paired → connect; a menu device → its menu (no staff login); no staff → PIN;
 * admin/cashier without a mode → mode. Super admin / biznes egasi (owner 2026-12-20: «menga ham Mini Appʼdagidek»): their
 * own home first — remotely until a restaurant is opened, on the Wi-Fi until «Restoranni ochish».
 */
export function routeFor(saved: Saved): Target {
  if (saved.remote) {
    if (!saved.remote.restaurantId || !saved.staff) return 'home';
    return saved.mode ?? 'mode';
  }
  if (!saved.deviceToken || (!saved.demo && !saved.server)) return 'connect';
  if (saved.menu) return 'menu';
  if (!saved.staffToken || !saved.staff) return 'login';
  if (saved.staff.cloud_role && !saved.opened) return 'home';
  if (!saved.mode) return 'mode';
  return saved.mode;
}

/** Screens reachable from every signed-in screen (each checks the person's role itself). */
const SHARED = ['settings', 'licenses', 'stop-list', 'sales', 'batches', 'purchases', 'control', 'staff', 'devices', 'signal', 'restaurants', 'owners'];

/** The super admin's / biznes egasi's home and the cloud screens under it (Mini App tree). */
const HOME = ['home', 'business', 'restaurant', 'signal', 'owners', 'journal'];

/**
 * First route segments a target may show. Not connected: the phone + PIN sign-in, pairing behind «Boshqa usul», or the
 * remote sign-in («Masofadan kirish»). `restaurants` is shared too: a remote person switches restaurants from the hub.
 * `remote`: the session is a cloud one. The Wi-Fi home also reaches the remote sign-in («Hamma bizneslar — bulut
 * orqali») and Sozlamalar; a cloud home does not (its sign-in is done, and Sozlamalar needs an open restaurant).
 */
export function allowedSegments(target: Target, remote = false): string[] {
  if (target === 'home') return remote ? HOME : [...HOME, 'remote', 'settings', 'licenses'];
  if (target === 'waiter' || target === 'kitchen' || target === 'mode') return [target, ...SHARED];
  if (target === 'connect') return ['connect', 'pair', 'remote'];
  // The remote picker: «Biznes egalari» (super admin) opens before any restaurant is picked.
  if (target === 'restaurants') return ['restaurants', 'owners'];
  return [target];
}

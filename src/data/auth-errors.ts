import { isApiError } from './http';
import type { Saved } from './session-store';

/**
 * What a failed request means for the session:
 * - `repair`: the kassa forgot this device (401 `device_unknown`) → pair / sign in again;
 * - `signout`: the staff token is dead (any other 401 while signed in) → PIN again;
 * - `pinRequired`: a restricted session (403 `pin_change_required`, a manager/director on a given PIN) → the PIN-change
 *   sheet in mandatory mode, until `/v1/auth/pin/change` succeeds;
 * - `remoteSignout`: signed in through pos-cloud and the cloud session is dead (401 `remote_session`; the cloud turns
 *   the kassa's own 401 into a 502, so any 401 there is the cloud's) → the remote sign-in. Nothing else counts remotely:
 *   no PIN pad, no pairing, no PIN change there;
 * - null: an ordinary error for the screen to show.
 * The phone sign-in's own 401 `login_invalid` is a wrong number or PIN, never a dead session.
 */
export type AuthAction = 'repair' | 'signout' | 'pinRequired' | 'remoteSignout' | null;

export function authActionOf(error: unknown, saved: Pick<Saved, 'staffToken' | 'staff'> & Partial<Pick<Saved, 'remote'>>): AuthAction {
  if (!isApiError(error)) return null;
  if (saved.remote) return error.status === 401 ? 'remoteSignout' : null;
  if (error.status === 403 && error.code === 'pin_change_required') {
    return saved.staffToken && saved.staff && saved.staff.must_change_pin !== true ? 'pinRequired' : null;
  }
  if (error.status !== 401 || error.code === 'login_invalid') return null;
  if (error.code === 'device_unknown') return 'repair';
  return saved.staffToken ? 'signout' : null;
}

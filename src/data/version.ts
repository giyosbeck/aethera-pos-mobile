import { useQuery } from '@tanstack/react-query';

import type { Health } from './contract';
import { scopeOf } from './endpoint';
import { atLeast } from './semver';
import { useSession } from './session';

/**
 * Whether the kassa's `version` (`GET /v1/health`) is `min` or newer, compared as numbers (0.1.9 < 0.1.11). The in-app
 * demo («…-demo») follows the newest contract.
 */
export function kassaAtLeast(version: string | undefined, min: string): boolean {
  if (version === undefined) return false;
  if (version.includes('demo')) return true;
  return atLeast(version, min);
}

/** Kassa 0.1.13: «Olib bordim» straight from new / started (the kitchen TVs only show; the waiter takes the dish off). */
export const SERVE_ANY_SINCE = '0.1.13';

/** Kassa 0.1.15: a manager / the director cancels a dish already cooked (`ready` / `served`, «otkaz»); 409 before. */
export const OTKAZ_SINCE = '0.1.15';

/**
 * Kassa 0.1.17: a menu phone / tablet (pairing `kind: "menu"`). Every older kassa refuses an unknown kind with 400
 * `bad_request` before it uses the code, so the connect screen says «update the kassa» and the code still pairs staff.
 */
export const MENU_DEVICE_SINCE = '0.1.17';

/**
 * For a rule that changed without a new route (a 404 cannot tell it): the kassa's version, read once per pairing every
 * few minutes and kept while the app runs (the waiter's home reads it first, so an order opens with it known).
 * `undefined` until the kassa answers, so a screen can hold buttons that would otherwise appear under a finger;
 * an unreadable version keeps the older behaviour: false.
 */
export function useKassaAtLeast(min: string): boolean | undefined {
  const health = useHealth();
  // `isFetched`, not `isPending`: a retry after a failed answer is pending again, and the order's buttons would blink.
  if (!health.isFetched) return undefined;
  return kassaAtLeast(health.data?.version, min);
}

const HEALTH_RETRY_MS = 10_000;

function useHealth() {
  const { api, saved } = useSession();
  return useQuery({
    queryKey: ['health', scopeOf(saved)],
    queryFn: api.health,
    retry: false,
    staleTime: 5 * 60_000,
    gcTime: Infinity,
    // No answer yet (the Wi-Fi is still coming up) keeps the switchable sections hidden, so ask again soon.
    refetchInterval: (query) => (query.state.data === undefined ? HEALTH_RETRY_MS : false),
  });
}

/**
 * Sections a restaurant can switch off (kassa setting `features_off`), so each client gets only what it bought. Added
 * 2026-12-25 for Sinov (owner: «stol kontroli va ofitsiant kontroli», orders inside the waiter's screens):
 * `purchases` = «Zakupka» with its ombor tab, `batches` = «Zagotovka» with its spisat tab, `sales` = «Sotuv»,
 * `kitchen` = «Oshxona ekrani» and the cook role, `cashier` = the cashier role, `stoplist`, `bron`, `report` = the
 * «Hisobot» tab, `bills` = «Tushum» and «Otkaz». iiko does all of these there; taking a name out of the setting brings
 * its section back. `pairing` is read by the sign-in screen (`discover.ts`).
 */
export type Section = 'purchases' | 'batches' | 'calls' | 'ratings' | 'sales' | 'kitchen' | 'cashier' | 'stoplist' | 'bron' | 'report' | 'bills';

/** Shown only once the kassa said it is not off: `undefined` = not known yet → hidden, so nothing vanishes under a finger. */
export const switchedOn = (off: ReadonlySet<string> | undefined, section: Section) => off !== undefined && !off.has(section);

/** The features this restaurant switched off (kassa setting `features_off`); an older kassa or no answer = none. */
export const featuresOff = (health: Health | undefined): ReadonlySet<string> => new Set(health?.features_off ?? []);

/**
 * {@link featuresOff} of the paired kassa, `undefined` until it answers, so a switched-off tile never shows for a moment
 * under a finger (owner 2026-12-20, Sinov: no Zakupka / Zagotovka there).
 */
export function useFeaturesOff(): ReadonlySet<string> | undefined {
  const health = useHealth();
  return health.data === undefined ? undefined : featuresOff(health.data);
}

/** {@link switchedOn} of the paired kassa: the one gate every entry point and the screen itself use. */
export const useSection = (section: Section): boolean => switchedOn(useFeaturesOff(), section);

/** The kassa's staff ladder (`role_ladder`, 2 since 2026-12-20); 1 = the older rules, also until it answers. */
export function useRoleLadder(): number {
  return useHealth().data?.role_ladder ?? 1;
}

/** «Stol boʻshadi»: this restaurant has no kassa screen, so the phone frees a table (health `free_table`). */
export const useFreeTable = (): boolean => useHealth().data?.free_table === true;

/**
 * Staff soft delete (health `staff_delete`, migration v20): «Oʻchirish», «Oʻchirilganlar», «Qayta tiklash». `undefined`
 * until the kassa answers; false on an older kassa (it would ignore `?status=deleted` and list everyone).
 */
export function useStaffDelete(): boolean | undefined {
  const health = useHealth();
  return health.isFetched ? health.data?.staff_delete === true : undefined;
}

/** The kassa sends pushes (`PUT /v1/push-token`, health `push`). False until it answers, and on an older one. */
export const useKassaPushes = (): boolean => Boolean(useHealth().data?.push);

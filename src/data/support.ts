import { useQuery } from '@tanstack/react-query';

import type { Api } from './api';
import { localDay } from './control';
import { isRemote, scopeOf } from './endpoint';
import { isApiError } from './http';
import { useSession } from './session';

/** One cheap request per feature newer than the kassa on site (0.1.2); 404 = this kassa does not have it. */
const PROBES = {
  sales: (api: Api) => api.stock('all'), // «Sotuv», kassa 0.1.5 (ombor)
  alerts: (api: Api) => api.alerts(), // «Nazorat», kassa 0.1.5+ (manager/director only)
  staff: (api: Api) => api.staff(), // «Xodimlar», kassa 0.1.5+ (manager/director only)
  batches: (api: Api) => api.products(), // «Zagotovka», kassa 0.1.7+
  purchases: (api: Api) => api.purchases(), // «Zakupka», kassa 0.1.11+ (manager/director only)
  spisat: (api: Api) => api.spisatList(), // «Spisat», kassa 0.1.13+ (not station-days: 0.1.12 has those, with a carry)
  ombor: (api: Api) => api.ombor(), // «Ombor» qoldiq, kassa 0.1.13+ (manager/director only)
  bron: (api: Api) => api.reservationSettings(), // «Bron», kassa 0.1.14+ (any staff)
  oversight: (api: Api) => api.devices(null, 1), // «Tushum», «Otkaz», «Qurilmalar», kassa 0.1.15+ (manager/director only)
} as const;
export type Feature = keyof typeof PROBES;
/** Remote: `/v1/devices` is never relayed (403), so «Tushum» / «Otkaz» ask the bills page instead (same kassa 0.1.15). */
const REMOTE_OVERSIGHT = (api: Api) => api.bills(localDay(0), null);
/** `no` only on a 404 (an older kassa); a 403, a network error or a probe still on its way is `unknown`. */
export type SupportState = 'yes' | 'no' | 'unknown';

/**
 * Whether the paired kassa has `feature`, so its entry is shown only when it works. Asked once per few minutes under
 * its own key (live events never refetch it), per pairing: switching from the demo to a real kassa asks again.
 * `enabled: false` for people who may not use it anyway (the kassa would say 403).
 */
export function useSupported(feature: Feature, enabled = true): boolean {
  return useSupportState(feature, enabled) === 'yes';
}

/** Like `useSupported`, for an entry that stays and says which kassa it needs («Zakupka»): it must tell «no» apart. */
export function useSupportState(feature: Feature, enabled = true): SupportState {
  const { api, saved } = useSession();
  const probe = useQuery({
    queryKey: ['probe', feature, scopeOf(saved)],
    queryFn: () =>
      (feature === 'oversight' && isRemote(saved) ? REMOTE_OVERSIGHT(api) : PROBES[feature](api)).then(
        () => true,
        (error: unknown) => {
          if (isApiError(error) && error.status === 404) return false;
          throw error;
        },
      ),
    retry: false,
    staleTime: 5 * 60_000,
    enabled,
  });
  if (!enabled || probe.data === undefined) return 'unknown';
  return probe.data ? 'yes' : 'no';
}

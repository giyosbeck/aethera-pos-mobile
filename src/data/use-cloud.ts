import { useMemo } from 'react';

import { createHomeApi } from './cloud-home';
import { cloudTransport } from './remote';
import { createAccountsApi } from './remote-accounts';
import { useSession } from './session';

/** The cloud's own routes for the signed-in remote person; null on the restaurant Wi-Fi (no cloud session there). */
export function useCloud() {
  const { saved } = useSession();
  const remote = saved.remote;
  return useMemo(() => {
    if (!remote) return null;
    const transport = cloudTransport(remote);
    return { remote, home: createHomeApi(transport), accounts: createAccountsApi(transport) };
  }, [remote]);
}

/** Query keys of the home tree (one prefix: a pull or a change refreshes all of it). */
export const homeKeys = {
  all: ['home'] as const,
  businesses: ['home', 'businesses'] as const,
  business: (id: string) => ['home', 'business', id] as const,
  alerts: (place: string, day: string) => ['home', 'alerts', place, day] as const,
};

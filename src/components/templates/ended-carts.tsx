import { useQueries } from '@tanstack/react-query';
import { useRouter, useSegments } from 'expo-router';
import { useEffect } from 'react';

import { keys } from '@/data/api';
import { dropCart, useUnsentOrders } from '@/data/cart-store';
import { useSession } from '@/data/session';

/**
 * Dishes picked for a bill that ended elsewhere (a manager freed the table, the 05:00 clean-up, the kassa closed it) can
 * never be sent, and nobody opens that order again; left in the cart they kept the «update required» screen away until
 * the app was restarted. So the kassa is asked about each such bill — again whenever the feed names a bill — and its own
 * «not open» empties the cart. Never a list the bill is missing from: that may be an old or a failed answer. Only on the
 * home page (as `UpdateGate`): on an open menu the dishes must not vanish under a finger, the kassa's refusal is said there.
 */
export function EndedCarts() {
  useSegments(); // rendered again after every navigation, so `canDismiss` is read anew
  const { canDismiss } = useRouter();
  const { api, saved } = useSession();
  const orders = useUnsentOrders();
  const asked = saved.staff !== null && !canDismiss() ? orders : [];
  const bills = useQueries({ queries: asked.map((id) => ({ queryKey: keys.order(id), queryFn: () => api.order(id), retry: false })) });
  const ended = asked.filter((_, i) => bills[i]?.data !== undefined && bills[i].data.status !== 'open').join(' ');
  useEffect(() => {
    if (ended) ended.split(' ').forEach(dropCart);
  }, [ended]);
  return null;
}

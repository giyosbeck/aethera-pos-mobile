import { useRouter, useSegments } from 'expo-router';
import type { ReactNode } from 'react';

import { useUnsentCart } from '@/data/cart-store';
import { useVersionGate, type FindNewer } from '@/update/use-version-gate';

import { UpdateRequired } from './update-required';

/**
 * Tier 4. A newer version in the store (or a newer APK of ours) replaces the app with the «update required» screen (owner
 * 2026-12-23). Never in the middle of work: unsent dishes, or any page opened over the home (an order, a form), are
 * finished first; the screen comes on the way back.
 */
export function UpdateGate({ children, find }: { children: ReactNode; find?: FindNewer }) {
  useSegments(); // rendered again after every navigation, so `canDismiss` is read anew
  const { canDismiss } = useRouter();
  const unsent = useUnsentCart();
  const release = useVersionGate({ busy: unsent || canDismiss(), find });
  return release ? <UpdateRequired release={release} /> : children;
}

import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { nextCursor, staleRoots } from './changes';
import type { ChangeEvent } from './contract';
import { isRemote } from './endpoint';
import { useSession } from './session';

type Listener = (events: ChangeEvent[]) => void;
type Live = { online: boolean; subscribe: (listener: Listener) => () => void };

const LiveContext = createContext<Live>({ online: true, subscribe: () => () => undefined });

/** Two misses in a row (≈ 2–4 s) before the banner: one dropped packet on restaurant Wi-Fi is not an outage. */
const FAILURES_FOR_OFFLINE = 2;
/** While offline, try again a little slower so a dead network does not drain the battery. */
const OFFLINE_RETRY_MS = 3000;
/** Offline with the screen off (APK 1.0.4 keeps the feed alive in a pocket): the phone may have left the restaurant. */
const OFFLINE_RETRY_BACKGROUND_MS = 30_000;

/**
 * Polls `GET /v1/changes` (contract: 2 s waiter, 1 s kitchen), marks the touched queries stale and hands the events to
 * listeners (ready alerts, kitchen sound). One chained loop, never overlapping requests.
 */
export function LiveProvider({ intervalMs, children }: { intervalMs: number; children: ReactNode }) {
  const { api, saved, handleAuthError } = useSession();
  const queryClient = useQueryClient();
  const [online, setOnline] = useState(true);
  const listeners = useRef(new Set<Listener>());
  // Remote (pos-cloud): no kassa token, the cloud session's headers ride on the transport; same polling.
  // A person who must set a new PIN first gets 403 on every poll: that is an answer, not «Aloqa yoʻq», so nothing is asked
  // until the PIN is changed.
  const enabled = (Boolean(saved.staffToken) && saved.staff?.must_change_pin !== true) || (isRemote(saved) && saved.staff !== null);
  // Nobody signed in, nothing asked: «Aloqa yoʻq» from before the sign-out would stand on the sign-in page for good, next to
  // a restaurant that answers, and greet the next person for a moment.
  if (!enabled && !online) setOnline(true);

  useEffect(() => {
    if (!enabled) return undefined;
    let stopped = false;
    let since: number | null = null;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    // A poll waiting on the kassa schedules the next one itself; a second one meanwhile (return to the app) would hand
    // the same events to the alert hooks twice.
    let busy = false;

    const schedule = (ms: number) => {
      if (stopped) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(tick, ms);
    };

    async function tick() {
      if (busy) return;
      busy = true;
      try {
        await poll();
      } finally {
        busy = false;
      }
    }

    async function poll() {
      try {
        if (since === null) {
          since = (await api.changes(0)).seq;
          await queryClient.invalidateQueries();
        } else {
          const response = await api.changes(since);
          const cursor = nextCursor(since, response);
          since = cursor.since;
          if (cursor.reset) await queryClient.invalidateQueries();
          else if (response.events.length > 0) {
            const roots = staleRoots(response.events);
            await queryClient.invalidateQueries({ predicate: (q) => roots.has(String(q.queryKey[0])) });
            listeners.current.forEach((listener) => listener(response.events));
          }
          if (cursor.more) return schedule(0);
        }
        if (failures >= FAILURES_FOR_OFFLINE) await queryClient.invalidateQueries();
        failures = 0;
        setOnline(true);
        schedule(intervalMs);
      } catch (error) {
        handleAuthError(error);
        failures += 1;
        if (failures >= FAILURES_FOR_OFFLINE) setOnline(false);
        const retry = AppState.currentState === 'active' ? OFFLINE_RETRY_MS : OFFLINE_RETRY_BACKGROUND_MS;
        schedule(failures >= FAILURES_FOR_OFFLINE ? retry : intervalMs);
      }
    }

    schedule(0);
    const appState = AppState.addEventListener('change', (state) => state === 'active' && schedule(0));
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      appState.remove();
    };
  }, [enabled, api, intervalMs, queryClient, handleAuthError]);

  const subscribe = useCallback((listener: Listener) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);
  const value = useMemo<Live>(() => ({ online, subscribe }), [online, subscribe]);

  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}

export const useLive = () => useContext(LiveContext);

/** Runs `handler` on every batch of live events while the calling screen is mounted. */
export function useLiveEvents(handler: Listener) {
  const { subscribe } = useLive();
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  useEffect(() => subscribe((events) => latest.current(events)), [subscribe]);
}

import * as Updates from 'expo-updates';
import { useEffect } from 'react';

/** Owner rule: every app checks for an OTA update at launch and every 30 minutes, downloads it quietly, and applies it
 * at the next launch (never reloads under a waiter's finger). Launch-time check: app.json `checkAutomatically`. */
export const UPDATE_CHECK_MS = 30 * 60 * 1000;

async function fetchIfAvailable(): Promise<void> {
  const check = await Updates.checkForUpdateAsync();
  if (check.isAvailable) await Updates.fetchUpdateAsync();
}

export function useBackgroundUpdates() {
  useEffect(() => {
    if (__DEV__ || !Updates.isEnabled) return undefined;
    const run = () => fetchIfAvailable().catch(() => undefined);
    run();
    const timer = setInterval(run, UPDATE_CHECK_MS);
    return () => clearInterval(timer);
  }, []);
}

/** What the settings/connect footer shows, so the team can see an OTA land. */
export function useUpdateInfo() {
  const { isUpdatePending, currentlyRunning } = Updates.useUpdates();
  return {
    pending: isUpdatePending,
    label: currentlyRunning.isEmbeddedLaunch ? 'embedded' : (currentlyRunning.updateId ?? '').slice(0, 8),
    runtime: currentlyRunning.runtimeVersion ?? '',
    channel: currentlyRunning.channel ?? '',
    apply: () => Updates.reloadAsync().catch(() => undefined),
  };
}

import { requireOptionalNativeModule } from 'expo';
import { useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { askOnReturn, findRequired, installedFrom, type Installed, type Release } from './version-gate';

/** This app's name in ~/giyos/projects/app-versions/apps.json. */
const APP_KEY = 'pos';

export const INSTALLED = installedFrom(Platform.OS, requireOptionalNativeModule<{ manifest?: unknown }>('ExponentConstants')?.manifest, true);

export type FindNewer = (installed: Installed | null) => Promise<Release | null>;

type Options = {
  /** Work that must not be interrupted (an open order, a running recording): the block waits until it ends. */
  busy?: boolean;
  installed?: Installed | null;
  find?: FindNewer;
  now?: () => number;
};

const findForThisApp: FindNewer = (installed) => findRequired(APP_KEY, installed);

/** The store version this phone must take before it can go on, or null. Asked on launch and on coming back. */
export function useVersionGate({ busy = false, installed = INSTALLED, find = findForThisApp, now = Date.now }: Options = {}): Release | null {
  const [required, setRequired] = useState<Release | null>(null);
  const blocked = useRef(false);

  useEffect(() => {
    let mounted = true;
    let leftAt: number | null = null;
    const ask = async () => {
      const release = await find(installed);
      if (!mounted) return;
      blocked.current = release !== null;
      setRequired(release);
    };
    void ask();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') leftAt = now();
      if (state !== 'active' || leftAt === null) return;
      const awayMs = now() - leftAt;
      leftAt = null;
      if (askOnReturn(blocked.current, awayMs)) void ask();
    });
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, [find, installed, now]);

  return busy ? null : required;
}

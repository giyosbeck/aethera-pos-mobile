import { requireOptionalNativeModule } from 'expo';
import * as Application from 'expo-application';
import * as Crypto from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Linking, Platform } from 'react-native';

import { APK_FEED_URL, isNewer, parseRelease, selfUpdates, toHex, type ApkRelease } from './apk-release';
import { UPDATE_CHECK_MS } from './updates';

type IntentLauncher = { startActivity: (action: string, params: { data: string; type: string; flags: number }) => Promise<unknown> };

/**
 * The installer intent needs the native ExpoIntentLauncher (package expo-intent-launcher), which the 1.0.0 APK does not
 * have, and this JS reaches that APK by OTA on the same runtime. So the module is looked up optionally — never
 * `require('expo-intent-launcher')`: Metro reports a failing module init as a fatal error before any catch runs.
 * Without it the APK link opens in the browser instead.
 */
const intentLauncher = () => requireOptionalNativeModule<IntentLauncher>('ExpoIntentLauncher');

const FLAG_GRANT_READ_URI_PERMISSION = 1;
const APK_MIME = 'application/vnd.android.package-archive';

export type ApkUpdateState =
  | { phase: 'idle' }
  | { phase: 'downloading'; release: ApkRelease }
  /** `file` null: an APK without the installer module — the link opens in the browser instead. */
  | { phase: 'ready'; release: ApkRelease; file: File | null }
  | { phase: 'failed'; release: ApkRelease; reason: string };

type ApkUpdate = { state: ApkUpdateState; install: () => Promise<void> };

const ApkUpdateContext = createContext<ApkUpdate>({ state: { phase: 'idle' }, install: async () => undefined });

async function fetchRelease(): Promise<ApkRelease | null> {
  const response = await fetch(APK_FEED_URL, { headers: { 'Cache-Control': 'no-cache' } });
  return response.ok ? parseRelease(await response.json()) : null;
}

const apkFile = (versionCode: number) => new File(Paths.cache, `aethera-pos-${versionCode}.apk`);

const sha256Of = async (file: File) => toHex(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, await file.bytes()));

/** Downloads the APK into the cache (or reuses an earlier download) and keeps it only if its sha256 matches the feed. */
async function download(release: ApkRelease): Promise<File> {
  const file = apkFile(release.versionCode);
  if (file.exists && (await sha256Of(file)) === release.sha256) return file;
  const saved = await File.downloadFileAsync(release.url, file, { idempotent: true });
  if ((await sha256Of(saved)) !== release.sha256) {
    saved.delete();
    throw new Error('sha256 mismatch');
  }
  return saved;
}

/**
 * Owner rule: the restaurant is visited once, the apps update themselves. JS goes by OTA; a new native APK is found in
 * the feed (at launch and every 30 min), downloaded and checked quietly, then one «Oʻrnatish» tap opens Android's
 * installer (Android never installs silently). This is also how phones move to a new runtime version.
 */
export function ApkUpdateProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ApkUpdateState>({ phase: 'idle' });
  const busy = useRef(false);
  /** versionCode already downloaded and offered: the 30-min check must not pull the same 60 MB again. */
  const offered = useRef<number | null>(null);

  useEffect(() => {
    if (__DEV__ || Platform.OS !== 'android') return undefined;
    const installed = Number(Application.nativeBuildVersion);
    if (!selfUpdates(installed)) return undefined; // a Google Play build: Play updates it
    if (Number.isInteger(installed) && apkFile(installed).exists) apkFile(installed).delete(); // the APK we came from
    const check = async () => {
      if (busy.current) return;
      busy.current = true;
      try {
        const release = await fetchRelease();
        if (!release || !isNewer(release, installed) || offered.current === release.versionCode) return;
        if (!intentLauncher()) {
          offered.current = release.versionCode;
          setState({ phase: 'ready', release, file: null });
          return;
        }
        setState({ phase: 'downloading', release });
        const file = await download(release);
        offered.current = release.versionCode;
        setState({ phase: 'ready', release, file });
      } catch {
        // Offline, feed missing, or a bad download: stay on this version and try again at the next check.
        setState((current) => (current.phase === 'ready' ? current : { phase: 'idle' }));
      } finally {
        busy.current = false;
      }
    };
    void check();
    const timer = setInterval(check, UPDATE_CHECK_MS);
    return () => clearInterval(timer);
  }, []);

  const install = useCallback(async () => {
    if (state.phase !== 'ready') return;
    const launcher = intentLauncher();
    if (!launcher || !state.file) {
      await Linking.openURL(state.release.url);
      return;
    }
    try {
      await launcher.startActivity('android.intent.action.VIEW', {
        data: state.file.contentUri,
        type: APK_MIME,
        flags: FLAG_GRANT_READ_URI_PERMISSION,
      });
    } catch (error) {
      offered.current = null; // let the next check offer it again (the verified file is reused, not downloaded)
      setState({ phase: 'failed', release: state.release, reason: error instanceof Error ? error.message : String(error) });
    }
  }, [state]);

  const value = useMemo(() => ({ state, install }), [state, install]);
  return <ApkUpdateContext.Provider value={value}>{children}</ApkUpdateContext.Provider>;
}

export const useApkUpdate = () => useContext(ApkUpdateContext);

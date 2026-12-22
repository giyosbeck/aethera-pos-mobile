/**
 * The Android APK release feed — `https://updates.aethera.uz/pos/android/latest.json`, next to the kassa's
 * `/pos/windows/` feed. Made by scripts/release-apk.sh:
 *   { "version": "1.0.1", "version_code": 2, "url": "https://…/aethera-pos-1.0.1.apk", "sha256": "<64 hex>" }
 * No ed25519 signature (the kassa .exe has one): Android itself refuses an update not signed with our release key, and
 * the sha256 from this HTTPS file is checked before the installer opens.
 */
export const APK_FEED_URL = process.env.EXPO_PUBLIC_APK_FEED_URL ?? 'https://updates.aethera.uz/pos/android/latest.json';

export type ApkRelease = { version: string; versionCode: number; url: string; sha256: string };

/** A feed we do not understand is ignored (never half-trusted). */
export function parseRelease(value: unknown): ApkRelease | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  const ok =
    typeof v.version === 'string' &&
    v.version.length > 0 &&
    Number.isInteger(v.version_code) &&
    (v.version_code as number) > 0 &&
    typeof v.url === 'string' &&
    /^https?:\/\/\S+\.apk$/i.test(v.url) &&
    typeof v.sha256 === 'string' &&
    /^[0-9a-f]{64}$/i.test(v.sha256);
  return ok
    ? { version: v.version as string, versionCode: v.version_code as number, url: v.url as string, sha256: (v.sha256 as string).toLowerCase() }
    : null;
}

/**
 * Google Play builds have versionCode 1000 + the sideload one (app.config.js, AETHERA_STORE=play). Play forbids an app
 * updating itself outside Play, so they never read the feed. Native, so it holds whatever JS an OTA brings.
 */
export const PLAY_VERSION_CODE_FROM = 1000;

export const selfUpdates = (installedCode: number) => Number.isInteger(installedCode) && installedCode < PLAY_VERSION_CODE_FROM;

/** Only a strictly higher versionCode is offered (Android blocks downgrades anyway). */
export const isNewer = (release: ApkRelease, installedCode: number) => Number.isInteger(installedCode) && release.versionCode > installedCode;

export const toHex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');

/**
 * "Yangilash majburiy": is the installed app older than the one its store serves today?
 * Copied from ~/giyos/projects/app-versions/client, where every rule here is tested: change it there first.
 * Anything unclear (offline, timeout, a strange answer, an unknown installed version) means "not blocked":
 * locking people out by mistake is worse than an old version living one more day.
 */

const FEED = 'https://updates.aethera.uz/apps';
const ANSWER_TIMEOUT_MS = 8_000;
/** Google Play builds of the apps we also hand out as an APK start at this versionCode; the APK stays below it. */
const FIRST_PLAY_CODE = 1000;
/** Back after a shorter break the person is in the middle of something, so nothing is asked. */
export const LONG_BREAK_MS = 30 * 60_000;

export type Release = { version: string; storeUrl: string };
export type Installed = { platform: 'ios' | 'android' | 'android-site'; version: string };

const isVersion = (value: unknown): value is string => typeof value === 'string' && /^\d{1,6}(\.\d{1,6}){1,3}$/u.test(value);

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

/** > 0 when `a` is newer. A missing part is zero: "1.0" equals "1.0.0". */
export function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  const length = Math.max(left.length, right.length);
  return Array.from({ length }, (_, i) => (left[i] ?? 0) - (right[i] ?? 0)).find((d) => d !== 0) ?? 0;
}

/** The service's answer, or null when nobody has to update (switched off, not in the store, or a wrong shape). */
export function decodeRelease(answer: unknown): Release | null {
  const { required, version, storeUrl } = asRecord(answer) ?? {};
  if (required !== true || !isVersion(version)) return null;
  return typeof storeUrl === 'string' && /^https:\/\/\S+$/u.test(storeUrl) ? { version, storeUrl } : null;
}

/** Only a strictly newer store version blocks; a build under store review is newer than the live one and passes. */
export const mustUpdate = (installed: Installed | null, release: Release | null): boolean =>
  installed !== null && release !== null && compareVersions(release.version, installed.version) > 0;

/**
 * What is installed, from the app config packed into the native build (`ExponentConstants.manifest`: a JSON string on
 * Android, an object on iOS). Never `Constants.expoConfig`: that is the running over-the-air update's config, so an old
 * binary would pass for a new one. `hasSiteApk`: the app is also handed out as an APK, which updates from its own page.
 */
export function installedFrom(os: string, packed: unknown, hasSiteApk = false): Installed | null {
  const config = asRecord(typeof packed === 'string' ? parseJson(packed) : packed);
  if (!config || !isVersion(config.version)) return null;
  if (os === 'ios') return { platform: 'ios', version: config.version };
  if (os !== 'android') return null;
  if (!hasSiteApk) return { platform: 'android', version: config.version };
  const code = asRecord(config.android)?.versionCode;
  if (typeof code !== 'number') return null; // which of the two it is decides where to update from
  return { platform: code < FIRST_PLAY_CODE ? 'android-site' : 'android', version: config.version };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/** The newer version this phone must take, or null. Never throws. */
export async function findRequired(app: string, installed: Installed | null, get: typeof fetch = fetch): Promise<Release | null> {
  if (!installed) return null;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), ANSWER_TIMEOUT_MS);
  try {
    const response = await get(`${FEED}/${app}/${installed.platform}/latest.json`, { signal: abort.signal });
    const release = response.ok ? decodeRelease(await response.json()) : null;
    return mustUpdate(installed, release) ? release : null;
  } catch {
    return null; // offline or no answer in time: let the person in
  } finally {
    clearTimeout(timer);
  }
}

/** On coming back: always ask again while blocked (the switch may be off by now), otherwise only after a long break. */
export const askOnReturn = (blocked: boolean, awayMs: number): boolean => blocked || awayMs >= LONG_BREAK_MS;

import { isNewer, parseRelease, PLAY_VERSION_CODE_FROM, selfUpdates, toHex } from './apk-release';

const SHA = 'ab'.repeat(32);
const FEED = { version: '1.0.1', version_code: 2, url: 'https://updates.aethera.uz/pos/android/aethera-pos-1.0.1.apk', sha256: SHA };

describe('APK release feed', () => {
  it('reads the feed written by scripts/release-apk.sh', () => {
    expect(parseRelease(FEED)).toEqual({ version: '1.0.1', versionCode: 2, url: FEED.url, sha256: SHA });
  });

  it('lowercases the hash so it compares equal to our own hex digest', () => {
    expect(parseRelease({ ...FEED, sha256: SHA.toUpperCase() })?.sha256).toBe(SHA);
  });

  it('ignores a feed it cannot fully trust instead of installing something half-described', () => {
    expect(parseRelease(null)).toBeNull();
    expect(parseRelease('latest')).toBeNull();
    expect(parseRelease({ ...FEED, sha256: 'abc' })).toBeNull(); // no real hash → nothing to verify against
    expect(parseRelease({ ...FEED, sha256: undefined })).toBeNull();
    expect(parseRelease({ ...FEED, version_code: '2' })).toBeNull(); // string code would compare wrongly
    expect(parseRelease({ ...FEED, version_code: 0 })).toBeNull();
    expect(parseRelease({ ...FEED, url: 'https://updates.aethera.uz/pos/windows/setup.exe' })).toBeNull();
    expect(parseRelease({ ...FEED, url: 'javascript:alert(1).apk' })).toBeNull();
    expect(parseRelease({ ...FEED, version: '' })).toBeNull();
  });

  it('offers only a strictly higher versionCode, so an installed phone never loops on its own version', () => {
    const release = parseRelease(FEED);
    if (!release) throw new Error('feed must parse');
    expect(isNewer(release, 1)).toBe(true);
    expect(isNewer(release, 2)).toBe(false);
    expect(isNewer(release, 3)).toBe(false);
    expect(isNewer(release, Number(undefined))).toBe(false); // unknown installed code: do nothing
  });

  it('keeps a Google Play build off the feed (Play forbids self-update), however high the feed goes', () => {
    expect(selfUpdates(4)).toBe(true); // the sideload 1.0.3 APK
    expect(selfUpdates(PLAY_VERSION_CODE_FROM - 1)).toBe(true);
    expect(selfUpdates(PLAY_VERSION_CODE_FROM + 4)).toBe(false); // its Play twin (app.config.js)
    expect(selfUpdates(Number(undefined))).toBe(false); // unknown installed code: do nothing
  });

  it('keeps the Play versionCode range in step with app.config.js', () => {
    process.env.AETHERA_STORE = 'play';
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const playConfig = require('../../app.config.js') as (input: { config: unknown }) => { android: { versionCode: number; permissions: string[]; blockedPermissions: string[] } };
      const android = { versionCode: 4, permissions: ['android.permission.CAMERA', 'android.permission.REQUEST_INSTALL_PACKAGES'] };
      const play = playConfig({ config: { android } }).android;
      expect(play.versionCode).toBe(PLAY_VERSION_CODE_FROM + 4);
      expect(selfUpdates(play.versionCode)).toBe(false);
      expect(play.permissions).toEqual(['android.permission.CAMERA']);
      expect(play.blockedPermissions).toEqual(['android.permission.REQUEST_INSTALL_PACKAGES', 'android.permission.SYSTEM_ALERT_WINDOW']);
    } finally {
      delete process.env.AETHERA_STORE;
    }
  });

  it('hex-encodes the digest the same way sha256sum prints it', () => {
    expect(toHex(new Uint8Array([0, 1, 15, 16, 255]).buffer)).toBe('00010f10ff');
  });
});

import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

/**
 * Goal 3 of the push work (PM 2026-12-21): one event rings a phone once. The kassa pushes only to phones the live feed
 * did not reach; these are the cases it cannot see — a push that lands while the app is open, and a feed that catches
 * up after the push already rang. On an app without push (Android 1.0.4 and older, which get this JS by OTA) nothing
 * changes.
 */
const mockApp: { version: string | null } = { version: '1.0.5' };
jest.mock('expo-application', () => ({
  __esModule: true,
  get nativeApplicationVersion() {
    return mockApp.version;
  },
}));
jest.mock('expo-notifications', () => ({ getPresentedNotificationsAsync: jest.fn(async () => []) }));

const version = (v: string | null) => {
  mockApp.version = v;
};
const presented = (...list: unknown[]) => jest.mocked(Notifications.getPresentedNotificationsAsync).mockResolvedValue(list as never);
type Rung = typeof import('./rung');
/** A fresh app run: what rang is remembered only while the app runs. */
const appRun = (): Rung => {
  let mod!: Rung;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- a new module instance per app run
    mod = require('./rung') as Rung;
  });
  return mod;
};
const push = (key: string | undefined) => ({ request: { identifier: '0:17', trigger: { type: 'push' }, content: { data: key ? { key } : {} } } }) as unknown as Notifications.Notification;
const local = (key: string) => ({ request: { identifier: key, trigger: null, content: { data: { orderId: 'o1' } } } }) as unknown as Notifications.Notification;

afterEach(() => jest.restoreAllMocks());
beforeEach(() => {
  version('1.0.5');
  presented();
});

describe('a push that lands while the app is open', () => {
  it('is silent and hidden when the feed already rang for that event', async () => {
    const { notRungYet, presentation, eventKey } = appRun();
    const key = eventKey.ready('i1');
    expect(await notRungYet([{ key }])).toEqual([{ key }]);
    expect(presentation(push(key))).toEqual({ shouldPlaySound: false, shouldSetBadge: false, shouldShowBanner: false, shouldShowList: false });
  });

  it('rings when the feed has not, and then the feed stays quiet for it', async () => {
    const { notRungYet, presentation } = appRun();
    expect(presentation(push('ready:i1'))).toMatchObject({ shouldPlaySound: true, shouldShowBanner: true, shouldShowList: true });
    expect(await notRungYet([{ key: 'ready:i1' }, { key: 'ready:i2' }])).toEqual([{ key: 'ready:i2' }]);
  });

  it('a push without a key is shown: better twice than never', () => {
    expect(appRun().presentation(push(undefined))).toMatchObject({ shouldPlaySound: true });
  });

  it("the app's own notification always rings, though its event is marked as rung just before", async () => {
    const { notRungYet, presentation } = appRun();
    await notRungYet([{ key: 'call:c1:1' }]);
    expect(presentation(local('call:c1:1'))).toMatchObject({ shouldPlaySound: true, shouldShowBanner: true });
  });
});

describe('the feed catching up after a push rang (the phone comes back to the app)', () => {
  it('stays quiet for a push still on the screen — iOS carries our data, Android only the tag', async () => {
    presented(
      { request: { identifier: 'A1B2', content: { data: { key: 'ready:i1' } } } },
      { request: { identifier: 'expo-notifications://foreign_notifications?tag=call%3Ac1%3A2&id=0', content: { data: { 'android.title': 'x' } } } },
    );
    const alerts = ['ready:i1', 'call:c1:2', 'call:c1:3', 'alert:a1'].map((key) => ({ key }));
    expect((await appRun().notRungYet(alerts)).map((a) => a.key)).toEqual(['call:c1:3', 'alert:a1']);
  });

  it('stays quiet for a push the person tapped (it leaves the screen with the tap)', async () => {
    const { markRung, notRungYet } = appRun();
    markRung(push('bron:r1:o1'));
    expect(await notRungYet([{ key: 'bron:r1:o1' }])).toEqual([]);
  });

  it('rings when the phone cannot say what is on the screen', async () => {
    jest.mocked(Notifications.getPresentedNotificationsAsync).mockRejectedValue(new Error('native'));
    expect(await appRun().notRungYet([{ key: 'ready:i1' }])).toHaveLength(1);
  });
});

it('the keys are the ones the kassa sends (contract «Push notifications»)', () => {
  const { eventKey } = appRun();
  expect([eventKey.ready('i'), eventKey.call('c', 2), eventKey.alert('a'), eventKey.bron('r', 'o')]).toEqual(['ready:i', 'call:c:2', 'alert:a', 'bron:r:o']);
});

/**
 * Android needs Firebase inside the APK: 1.0.5 is the first with it. The iPhone app had its half from the first store
 * build, 1.0.3 (commit 0086ab4: same expo-notifications, `aps-environment` in the entitlements).
 */
describe('which installed app has push', () => {
  it.each([
    ['android', '1.0.3', false], ['android', '1.0.4', false], ['android', '1.0.5', true], ['android', '1.0.10', true], ['android', '1.1.0', true], ['android', null, false],
    ['ios', '1.0.2', false], ['ios', '1.0.3', true], ['ios', '1.0.4', true], ['ios', '1.0.5', true], ['ios', null, false],
    ['web', '1.0.5', false],
  ] as const)('%s %s → %s', (os, v, expected) => {
    jest.replaceProperty(Platform, 'OS', os);
    version(v);
    expect(appRun().hasPush()).toBe(expected);
  });

  it('an older APK is not even asked what is on its screen, and rings as before', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    version('1.0.4');
    jest.mocked(Notifications.getPresentedNotificationsAsync).mockClear();
    const { notRungYet } = appRun();
    expect(await notRungYet([{ key: 'ready:i1' }])).toHaveLength(1);
    expect(await notRungYet([{ key: 'ready:i1' }])).toHaveLength(1);
    expect(Notifications.getPresentedNotificationsAsync).not.toHaveBeenCalled();
  });
});

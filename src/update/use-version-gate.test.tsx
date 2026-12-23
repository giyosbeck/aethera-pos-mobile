import { act } from 'react';
import { AppState, Text } from 'react-native';
import { createRoot } from 'test-renderer';

import { useVersionGate } from './use-version-gate';
import { findRequired, installedFrom, LONG_BREAK_MS, type Installed, type Release } from './version-gate';

// Copied from ~/giyos/projects/app-versions/client together with the two files it tests.
const NEWER: Release = { version: '9.0.0', storeUrl: 'https://store.example/app' };
const phone = (version: string): Installed => ({ platform: 'android', version });
const answering = (body: unknown) => (async () => ({ ok: true, json: async () => body })) as unknown as typeof fetch;

type Find = () => Promise<Release | null>;
let turnTo: (state: string) => void = () => undefined;
let clock = 0;
const now = () => clock;
const installed = phone('1.0.0');

function Probe({ find, busy }: { find: Find; busy?: boolean }) {
  const release = useVersionGate({ find, busy, installed, now });
  return <Text>{release ? `blocked: ${release.version}` : 'free'}</Text>;
}

async function open(find: Find, busy = false) {
  const root = createRoot();
  await act(async () => root.render(<Probe find={find} busy={busy} />));
  return {
    text: () => JSON.stringify(root.container.toJSON()),
    setBusy: (next: boolean) => act(async () => root.render(<Probe find={find} busy={next} />)),
  };
}
const leaveFor = (ms: number) =>
  act(async () => {
    turnTo('background');
    clock += ms;
    turnTo('active');
  });

beforeEach(() => {
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    turnTo = listener as (state: string) => void;
    return { remove: () => undefined } as ReturnType<typeof AppState.addEventListener>;
  });
});
afterEach(() => jest.restoreAllMocks());

describe('who has to update', () => {
  const live = { version: '1.10.0', required: true, storeUrl: NEWER.storeUrl };

  it('blocks a phone older than the store; lets the live and the reviewed (newer) build in', async () => {
    expect(await findRequired('x', phone('1.9.9'), answering(live))).toEqual({ version: '1.10.0', storeUrl: NEWER.storeUrl });
    expect(await findRequired('x', phone('1.10.0'), answering(live))).toBeNull();
    expect(await findRequired('x', phone('1.11.0'), answering(live))).toBeNull();
  });

  it('lets everyone in when offline, switched off, not in the store or on a strange answer', async () => {
    const offline = (async () => Promise.reject(new TypeError('Network request failed'))) as typeof fetch;
    expect(await findRequired('x', phone('1.0.0'), offline)).toBeNull();
    for (const answer of [null, {}, { ...live, required: false }, { ...live, version: null }, { ...live, storeUrl: 'x' }]) {
      expect(await findRequired('x', phone('1.0.0'), answering(answer))).toBeNull();
    }
  });

  it('trusts only the config packed into the native build', () => {
    expect(installedFrom('ios', { version: '1.0.0' })?.version).toBe('1.0.0');
    expect(installedFrom('android', '{"version":"1.0.0"}')?.version).toBe('1.0.0');
    expect(installedFrom('android', undefined)).toBeNull();
  });
});

describe('when the block appears and goes away', () => {
  it('blocks at launch', async () => {
    const app = await open(async () => NEWER);
    expect(app.text()).toContain('blocked: 9.0.0');
  });

  it('waits for the work in progress to end', async () => {
    const app = await open(async () => NEWER, true);
    expect(app.text()).toContain('free');
    await app.setBusy(false);
    expect(app.text()).toContain('blocked');
  });

  it('asks again only after a long break', async () => {
    const find = jest.fn<Promise<Release | null>, []>().mockResolvedValueOnce(null).mockResolvedValue(NEWER);
    const app = await open(find);
    await leaveFor(LONG_BREAK_MS - 1);
    expect(find).toHaveBeenCalledTimes(1);
    expect(app.text()).toContain('free');
    await leaveFor(LONG_BREAK_MS);
    expect(app.text()).toContain('blocked');
  });

  it('frees people as soon as the server switch is off', async () => {
    const find = jest.fn<Promise<Release | null>, []>().mockResolvedValueOnce(NEWER).mockResolvedValue(null);
    const app = await open(find);
    expect(app.text()).toContain('blocked');
    await leaveFor(1_000);
    expect(app.text()).toContain('free');
  });
});

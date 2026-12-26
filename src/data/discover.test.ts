import { candidates, discover, discoverWithRetry, isKassaHealth, SUBNETS, type FetchLike } from './discover';

/** What the Sinov kassa 0.1.19 answers today (checked on the LAN 2026-12-20): no `phone_login` yet. */
const OLD_HEALTH = { ok: true, restaurant: 'Test oshxona', server_time: '2026-12-20T07:11:11Z', version: '0.1.19', web: 'exe-0.1.19' };
const NEW_HEALTH = { ...OLD_HEALTH, phone_login: true };

type Answer = unknown | 'hang';

/**
 * A fake LAN: listed hosts answer with their JSON (or never answer, like a dead IP, until aborted); every other host
 * refuses at once. `calls` keeps the probe order and `aborted` the probes the search stopped.
 */
function lan(answers: Record<string, Answer>) {
  const calls: string[] = [];
  const aborted: string[] = [];
  const fetchFn: FetchLike = (url, { signal }) => {
    const host = /^http:\/\/([^/]+)\/v1\/health$/.exec(url)?.[1] ?? '';
    calls.push(host);
    const answer = answers[host];
    if (answer === undefined) return Promise.reject(new Error('ECONNREFUSED'));
    if (answer === 'hang') {
      return new Promise((_, reject) =>
        signal.addEventListener('abort', () => {
          aborted.push(host);
          reject(new Error('aborted'));
        }),
      );
    }
    return Promise.resolve({ ok: true, json: async () => answer });
  };
  return { fetchFn, calls, aborted };
}

describe('kassa discovery on the restaurant Wi-Fi (phone + PIN sign-in, 2026-12-20)', () => {
  it('recognises our kassa by the health fields every kassa version sends, not by phone_login', () => {
    expect(isKassaHealth(OLD_HEALTH)).toBe(true);
    expect(isKassaHealth(NEW_HEALTH)).toBe(true);
    // A router or printer that happens to answer 200 on :7070 is not a kassa.
    expect(isKassaHealth({ ok: true })).toBe(false);
    expect(isKassaHealth({ status: 'ok', version: '1' })).toBe(false);
    expect(isKassaHealth(null)).toBe(false);
    expect(isKassaHealth('<html>')).toBe(false);
  });

  it('tells a phone-and-PIN-only restaurant (features_off: pairing) so «Boshqa usul» can hide; any other list keeps it', async () => {
    const only = lan({ '10.5.5.5:7070': { ...NEW_HEALTH, features_off: ['purchases', 'batches', 'pairing'] } });
    expect(await discover({ lastServer: { host: '10.5.5.5', port: 7070 }, fetchFn: only.fetchFn })).toMatchObject({ pairing: false });
    const stock = lan({ '10.5.5.5:7070': { ...NEW_HEALTH, features_off: ['purchases'] } });
    expect(await discover({ lastServer: { host: '10.5.5.5', port: 7070 }, fetchFn: stock.fetchFn })).toMatchObject({ pairing: true });
  });

  it('probes the last kassa first and stops there when it answers (no scan at all)', async () => {
    const net = lan({ '10.5.5.5:7070': NEW_HEALTH });
    const found = await discover({ lastServer: { host: '10.5.5.5', port: 7070 }, fetchFn: net.fetchFn });
    expect(found).toEqual({ address: { host: '10.5.5.5', port: 7070 }, phoneLogin: true, restaurant: 'Test oshxona', pairing: true, plain: false });
    expect(net.calls).toEqual(['10.5.5.5:7070']);
  });

  it('falls back to the scan when the last kassa moved, without probing that address twice', async () => {
    const net = lan({ '192.168.0.20:7070': NEW_HEALTH });
    const found = await discover({ lastServer: { host: '192.168.0.20', port: 7070 }, fetchFn: net.fetchFn });
    expect(found?.address.host).toBe('192.168.0.20');
    expect(net.calls).toEqual(['192.168.0.20:7070']);

    const moved = lan({ '192.168.1.20:7070': NEW_HEALTH });
    const again = await discover({ lastServer: { host: '192.168.0.20', port: 7070 }, fetchFn: moved.fetchFn });
    expect(again?.address).toEqual({ host: '192.168.1.20', port: 7070 });
    expect(moved.calls.filter((h) => h === '192.168.0.20:7070')).toHaveLength(1);
    expect(moved.calls[1]).toBe('192.168.0.1:7070');
  });

  it('scans 192.168.0.x first (the kassa is 192.168.0.20), then the other subnets in order', async () => {
    const net = lan({});
    expect(await discover({ fetchFn: net.fetchFn })).toBeNull();
    expect(net.calls).toHaveLength(SUBNETS.length * 254);
    expect(net.calls.slice(0, 3)).toEqual(['192.168.0.1:7070', '192.168.0.2:7070', '192.168.0.3:7070']);
    const subnetOrder = [...new Set(net.calls.map((h) => h.split('.').slice(0, 3).join('.')))];
    expect(subnetOrder).toEqual(['192.168.0', '192.168.1', '192.168.100', '10.0.0', '192.168.88', '192.168.8', '10.0.1']);
    expect(candidates(null)).toHaveLength(SUBNETS.length * 254);
  });

  it('takes the first kassa that answers and stops scanning (a later subnet is never reached)', async () => {
    const net = lan({ '192.168.0.1:7070': { ok: true }, '192.168.0.20:7070': NEW_HEALTH, '192.168.1.5:7070': NEW_HEALTH });
    const found = await discover({ fetchFn: net.fetchFn });
    expect(found?.address).toEqual({ host: '192.168.0.20', port: 7070 });
    expect(net.calls.some((h) => h.startsWith('192.168.1.'))).toBe(false);
  });

  it('gives up on a silent address after the timeout and keeps scanning', async () => {
    const hanging = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`192.168.0.${i + 1}:7070`, 'hang' as const]));
    const net = lan({ ...hanging, '192.168.0.50:7070': OLD_HEALTH });
    const found = await discover({ fetchFn: net.fetchFn, timeoutMs: 20, concurrency: 4 });
    expect(found?.address.host).toBe('192.168.0.50');
    // Every silent probe was cut off by its own timer, not left hanging.
    expect(net.aborted.sort()).toEqual(Object.keys(hanging).sort());
  });

  it('says phoneLogin false for an older kassa (Namuna): the app pairs with a code instead', async () => {
    const net = lan({ '192.168.0.20:7070': OLD_HEALTH });
    const found = await discover({ fetchFn: net.fetchFn });
    expect(found).toEqual({ address: { host: '192.168.0.20', port: 7070 }, phoneLogin: false, restaurant: 'Test oshxona', pairing: true, plain: false });
  });

  it('stops every probe and answers null when cancelled', async () => {
    const all = Object.fromEntries(candidates(null, ['192.168.0']).map((a) => [`${a.host}:7070`, 'hang' as const]));
    const net = lan(all);
    const cancel = new AbortController();
    const search = discover({ fetchFn: net.fetchFn, signal: cancel.signal, subnets: ['192.168.0'], timeoutMs: 60_000, concurrency: 8 });
    await Promise.resolve();
    cancel.abort();
    expect(await search).toBeNull();
    expect(net.calls).toHaveLength(8);
    expect(net.aborted).toHaveLength(8);
  });

  it('scans once more after an empty first pass (iOS «Local Network» prompt kills the first one)', async () => {
    let allowed = false;
    const base = lan({ '192.168.0.20:7070': NEW_HEALTH });
    const fetchFn: FetchLike = (url, init) => (allowed ? base.fetchFn(url, init) : Promise.reject(new Error('local network denied')));
    let passes = 0;
    const counting: FetchLike = (url, init) => {
      if (url.includes('//192.168.0.1:')) {
        passes += 1;
        if (passes === 2) allowed = true;
      }
      return fetchFn(url, init);
    };
    const found = await discoverWithRetry({ fetchFn: counting, subnets: ['192.168.0'] });
    expect(found?.address.host).toBe('192.168.0.20');
    expect(passes).toBe(2);

    const never = lan({});
    expect(await discoverWithRetry({ fetchFn: never.fetchFn, subnets: ['192.168.0'] })).toBeNull();
    expect(never.calls).toHaveLength(2 * 254);
  });
});

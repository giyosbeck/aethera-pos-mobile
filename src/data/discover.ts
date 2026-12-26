import { isPlain } from '@/theme/plain';

import { DEFAULT_PORT, type ServerAddress } from './connect-link';

/** The kassa found on the restaurant Wi-Fi; `phoneLogin`: it has `POST /v1/auth/login` (else pair with a code). */
/** `pairing: false` = this restaurant signs in by phone + PIN only (health `features_off` has `pairing`, owner 2026-12-20). */
/** `plain`: its words and screens are the plain ones (`theme/plain.tsx`), already before anyone signs in. */
export type Found = { address: ServerAddress; phoneLogin: boolean; restaurant: string; pairing: boolean; plain: boolean };

/** The part of `fetch` discovery uses, injectable for tests (and plain Node for the LAN check). */
export type FetchLike = (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<{
  ok: boolean;
  json: () => Promise<unknown>;
}>;

export type DiscoverOptions = {
  /** The kassa this phone used before: probed first, alone. */
  lastServer?: ServerAddress | null;
  fetchFn?: FetchLike;
  /** Cancels the whole search (screen left, «Boshqa usul»): every probe in flight is aborted, the answer is null. */
  signal?: AbortSignal;
  timeoutMs?: number;
  concurrency?: number;
  subnets?: readonly string[];
  port?: number;
};

/**
 * The /24 networks restaurant routers hand out, most likely first. Without expo-network the app cannot read its own
 * IP, so it walks these. 192.168.0.x first: the Sinov kassa lives there.
 */
export const SUBNETS = ['192.168.0', '192.168.1', '192.168.100', '10.0.0', '192.168.88', '192.168.8', '10.0.1'] as const;
export const PROBE_TIMEOUT_MS = 1500;
export const PROBE_CONCURRENCY = 48;

/**
 * Our kassa's `GET /v1/health` (contract): `{ ok: true, restaurant, version, server_time, … }`. Only fields every kassa
 * version sends: `phone_login` is new and `web` is not in the contract.
 */
export function isKassaHealth(
  body: unknown,
): body is { ok: true; restaurant: string; version: string; phone_login?: unknown; features_off?: unknown } {
  if (typeof body !== 'object' || body === null) return false;
  const health = body as Record<string, unknown>;
  return health.ok === true && typeof health.restaurant === 'string' && typeof health.version === 'string';
}

const sameAddress = (a: ServerAddress, b: ServerAddress) => a.host === b.host && a.port === b.port;

/** Every address to try, in order: the last kassa, then hosts 1–254 of each subnet. */
export function candidates(lastServer: ServerAddress | null | undefined, subnets: readonly string[] = SUBNETS, port = DEFAULT_PORT): ServerAddress[] {
  const scan = subnets.flatMap((subnet) => Array.from({ length: 254 }, (_, i) => ({ host: `${subnet}.${i + 1}`, port })));
  if (!lastServer) return scan;
  return [lastServer, ...scan.filter((address) => !sameAddress(address, lastServer))];
}

/** One `GET /v1/health` with its own timeout, also stopped by the search's abort. Any failure = not the kassa. */
async function probe(fetchFn: FetchLike, address: ServerAddress, timeoutMs: number, stop: AbortSignal): Promise<Found | null> {
  if (stop.aborted) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onStop = () => controller.abort();
  stop.addEventListener('abort', onStop);
  try {
    const response = await fetchFn(`http://${address.host}:${address.port}/v1/health`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    const body = await response.json();
    if (!isKassaHealth(body)) return null;
    const off = Array.isArray(body.features_off) ? body.features_off : [];
    return { address, phoneLogin: body.phone_login === true, restaurant: body.restaurant, pairing: !off.includes('pairing'), plain: isPlain(new Set(off)) };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    stop.removeEventListener('abort', onStop);
  }
}

/**
 * Finds the kassa on the restaurant Wi-Fi: the last kassa first, then a /24 scan of `subnets` in order, `concurrency`
 * probes at a time. The first kassa that answers wins and every other probe is aborted. null = nothing answered (or
 * cancelled).
 */
export async function discover(options: DiscoverOptions = {}): Promise<Found | null> {
  const {
    lastServer = null,
    fetchFn = fetch as unknown as FetchLike,
    signal,
    timeoutMs = PROBE_TIMEOUT_MS,
    concurrency = PROBE_CONCURRENCY,
    subnets = SUBNETS,
    port = DEFAULT_PORT,
  } = options;
  const stop = new AbortController();
  const onCancel = () => stop.abort();
  signal?.addEventListener('abort', onCancel);
  if (signal?.aborted) stop.abort();
  try {
    if (lastServer) {
      const known = await probe(fetchFn, lastServer, timeoutMs, stop.signal);
      if (known) return known;
    }
    const queue = candidates(null, subnets, port).filter((address) => !lastServer || !sameAddress(address, lastServer));
    let next = 0;
    let found: Found | null = null;
    const worker = async () => {
      while (!stop.signal.aborted && next < queue.length) {
        const address = queue[next];
        next += 1;
        if (!address) return;
        const hit = await probe(fetchFn, address, timeoutMs, stop.signal);
        if (hit && !found) {
          found = hit;
          stop.abort();
        }
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
    return signal?.aborted ? null : found;
  } finally {
    signal?.removeEventListener('abort', onCancel);
    stop.abort();
  }
}

/**
 * iOS asks «Local Network» permission on the first LAN request, and that first scan's probes fail while the prompt is
 * up. So an empty pass gets one automatic second pass (`passes` = 2) before the screen says «not found».
 */
export async function discoverWithRetry(options: DiscoverOptions = {}, passes = 2): Promise<Found | null> {
  for (let pass = 0; pass < passes; pass += 1) {
    if (options.signal?.aborted) return null;
    const found = await discover(options);
    if (found) return found;
  }
  return null;
}

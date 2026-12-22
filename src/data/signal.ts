import { useEffect, useState } from 'react';

import type { CameraAlert } from './contract';

/**
 * «Ofitsiant kelmadi» evidence: the camera writes a GIF per minute of waiting on the restaurant Mac (aethera-kamera
 * isbot, manifest v1). The kassa gives managers one signed link to the newest GIF (`clip_url` = «…-oxirgi.gif?k=…»);
 * the same signature opens the series list («….json») and every minute's GIF. They are read straight from the camera
 * panel on the restaurant Wi-Fi (no kassa or contract change) — with plain fetch / Image, never the kassa API client,
 * so the device and staff tokens never go to that host.
 */
export type ClipSeries = { origin: string; day: string; stem: string; query: string };

const CLIP = /^(https?:\/\/[^/@?#\s]+)\/klip\/(\d{4}-\d{2}-\d{2})\/([\w.-]{1,100})-oxirgi\.gif(\?[^#\s]*)?$/;

/** The series behind a manager's `clip_url`; anything else (another page, a link with a login in it) → null. */
export function seriesOf(clipUrl: string | null | undefined): ClipSeries | null {
  const m = typeof clipUrl === 'string' ? CLIP.exec(clipUrl) : null;
  if (!m) return null;
  return { origin: m[1]!, day: m[2]!, stem: m[3]!, query: m[4] ?? '' };
}

/**
 * Remote (pos-cloud relay): the kassa never sends a LAN link out; an alert with camera proof says `clip_url: "cloud"`
 * and the series is fetched through the cloud by alert id (`remote-clip.ts`).
 */
export const isCloudClip = (clipUrl: string | null | undefined): boolean => clipUrl === 'cloud';

const VIDEO = /^https?:\/\/[^/@?#\s]+\/klip\/[\w./-]{1,200}\.mp4(\?[^#\s]*)?$/;

/**
 * The camera's mp4 clip (kitchen after hours, storage door) that opens in the phone's player — APK 1.0.3 has no in-app
 * player. Only a plain http(s) panel link: no other scheme (an intent, a phone number), no login, no «..».
 */
export function videoOf(clipUrl: string | null | undefined): string | null {
  return typeof clipUrl === 'string' && VIDEO.test(clipUrl) && !clipUrl.includes('..') ? clipUrl : null;
}

export const manifestUrl = (s: ClipSeries) => `${s.origin}/klip/${s.day}/${s.stem}.json${s.query}`;

/** One minute's GIF. Never the «-oxirgi» alias: same address, new picture every minute — an image cache would keep the old one. */
export const gifUrl = (s: ClipSeries, name: string) => `${s.origin}/klip/${s.day}/${encodeURIComponent(name)}${s.query}`;

export type ClipGif = {
  wait_s: number;
  wait: string | null;
  gif: string;
  gif_s: number | null;
  covered_s: number | null;
  /** Seconds from the moment the guests sat down to the GIF's first frame; negative: it starts before (owner: −30 s). */
  from_s: number | null;
  speed: string | null;
};
export type ClipManifest = {
  table: string | null;
  seated_at: string | null;
  signal_at: string | null;
  status: 'open' | 'closed';
  closed_kind: string | null;
  closed_reason: string | null;
  /**
   * Camera (PM 2026-12-19): how «keldi» was proven — a visit, a change on the table, an order. A word this app does not
   * know yet → `other` (a general «the camera confirmed»: PM, never crash, never hide it); absent → null.
   */
  dalil: Dalil | 'other' | null;
  gifs: ClipGif[];
};
export const DALILS = ['tashrif', 'stol_usti', 'buyurtma'] as const;
export type Dalil = (typeof DALILS)[number];
const dalilOf = (v: unknown): Dalil | 'other' | null =>
  (DALILS as readonly unknown[]).includes(v) ? (v as Dalil) : typeof v === 'string' && v.trim() !== '' ? 'other' : null;

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const txt = (v: unknown, max = 200) => (typeof v === 'string' && v.length <= max ? v : null);

/** Manifest v1 only, and only this series' own GIFs (another version or shape → null: the page says «no GIF», no guess). */
export function parseManifest(raw: unknown, s: ClipSeries): ClipManifest | null {
  const m = raw as Record<string, unknown> | null;
  if (!m || typeof m !== 'object' || m['version'] !== 1) return null;
  return readManifest(m, (name) => name.startsWith(`${s.stem}-`));
}

/**
 * The manifest's fields as this app shows them, from the camera's v1 `.json` or the same shape pos-cloud relays
 * (remote); a GIF name must pass `ownGif` and look like a plain `….gif` file name.
 */
export function readManifest(m: Record<string, unknown>, ownGif: (name: string) => boolean): ClipManifest | null {
  if (!Array.isArray(m['gifs'])) return null;
  const status = m['status'] === 'open' || m['status'] === 'closed' ? m['status'] : null;
  if (!status) return null;
  const gifs = (m['gifs'] as unknown[]).flatMap((g): ClipGif[] => {
    const e = g as Record<string, unknown> | null;
    const name = txt(e?.['gif'], 140);
    const waitS = num(e?.['wait_s']);
    if (!e || !name || waitS === null || !ownGif(name) || !/^[\w.-]+\.gif$/.test(name)) return [];
    return [{ wait_s: waitS, wait: txt(e['wait'], 10), gif: name, gif_s: num(e['gif_s']), covered_s: num(e['covered_s']), from_s: num(e['from_s']), speed: txt(e['speed'], 10) }];
  });
  return {
    table: txt(m['table'], 80), seated_at: txt(m['seated_at'], 40), signal_at: txt(m['signal_at'], 40), status,
    closed_kind: txt(m['closed_kind'], 20), closed_reason: txt(m['closed_reason'], 120), dalil: dalilOf(m['dalil']), gifs,
  };
}

/** «3:05» from milliseconds (never negative). */
export function mss(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Seconds from seating as «−0:30» / «+3:00» (U+2212 minus). */
export const offset = (s: number) => `${s < 0 ? '\u2212' : '+'}${mss(Math.abs(s) * 1000)}`;

/** A minute chip: where that GIF ends, «+3:00» after the guests sat down. */
export const chipOf = (g: ClipGif) => offset(g.wait_s);

/**
 * What one GIF shows: the stretch it covers around seating («−0:30 … +3:00», PM 2026-12-19: the camera starts 30 s
 * before the guests sit down), «3:30» of video in 15 s at 14×, and how long before seating it starts (if it does).
 */
export function captionOf(g: ClipGif): { range: string | null; covered: string; seconds: number; speed: string; earlyBy: string | null } {
  return {
    range: g.from_s !== null ? `${offset(g.from_s)} \u2026 ${offset(g.wait_s)}` : null,
    covered: mss((g.covered_s ?? g.wait_s) * 1000),
    seconds: g.gif_s ?? 15,
    speed: (g.speed ?? '').replace('x', '×'),
    earlyBy: g.from_s !== null && g.from_s < 0 ? mss(-g.from_s * 1000) : null,
  };
}

/** The same table's other alerts of that kind, newest first (sorted here: the page must not depend on the list's order). */
export function sameTable(alerts: readonly CameraAlert[], alert: CameraAlert): CameraAlert[] {
  const place = alert.table ?? alert.zone;
  if (!place) return [];
  return alerts
    .filter((a) => a.id !== alert.id && a.kind === alert.kind && (a.table ?? a.zone) === place)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/** The camera's text without its GIF note: the GIF is on this page. */
export const detailOf = (text: string) => text.split(' · ').filter((p) => p && !p.startsWith('GIF')).join(' · ');

/**
 * The series list, read on the restaurant Wi-Fi. 404 = the camera has not written it yet (null, like an unknown
 * version); anything else that fails throws, and the page says the GIF opens only on the restaurant Wi-Fi.
 */
export async function fetchManifest(s: ClipSeries, timeoutMs = 8000): Promise<ClipManifest | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(manifestUrl(s), { signal: ctl.signal });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`clip list ${res.status}`);
    return parseManifest(await res.json(), s);
  } finally {
    clearTimeout(timer);
  }
}

/** The clock, ticking while `live` (a running «kutmoqda» figure); frozen otherwise. */
export function useNow(live: boolean, everyMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [live, everyMs]);
  return now;
}

/**
 * A camera signal's page, built from the notification's own data (an older one in the tray has only `alertId`: today,
 * no table). `kind` words the waiter's page (`table_seated` = «mehmon oʻtirdi», never «ofitsiant kelmadi»). No
 * `alertId` → null.
 */
export function signalRoute(data: unknown): { pathname: '/signal'; params: Record<string, string> } | null {
  const d = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  const id = d['alertId'];
  if (typeof id !== 'string' || id === '' || id.length > 100) return null;
  const params: Record<string, string> = { id };
  for (const key of ['day', 'table'] as const) {
    const v = d[key];
    if (typeof v === 'string' && v !== '' && v.length <= 80) params[key] = v;
  }
  const kind = d['kind'];
  if (typeof kind === 'string' && /^[a-z_]{1,40}$/.test(kind)) params['kind'] = kind;
  // UTC «…Z»: a «+05:00» can come back from the route as a space, and the waiter's «… oldin» would quietly vanish.
  const at = typeof d['at'] === 'string' ? Date.parse(d['at']) : Number.NaN;
  if (Number.isFinite(at)) params['at'] = new Date(at).toISOString();
  return { pathname: '/signal', params };
}

export type TapRoute =
  | { pathname: '/signal'; params: Record<string, string> }
  | { pathname: '/waiter/order/[id]'; params: { id: string } }
  | { pathname: '/control' | '/waiter' | '/waiter/bron' };

const idOf = (v: unknown): string | null => (typeof v === 'string' && v !== '' && v.length <= 100 ? v : null);

/**
 * Where a tapped notification goes (owner 2026-12-19: every notification opens its page in the app, item 6): a camera
 * signal → its signal page; a ready dish → the waiter's order; a guest call → «Nazorat» for a manager / director (they
 * close it there), the tables for a waiter; a bron seating → Bron (waiter screens only: a manager on the hub just opens
 * the app). Anything else → null: the app opens as before.
 */
export function notificationRoute(data: unknown, manager: boolean): TapRoute | null {
  const signal = signalRoute(data);
  if (signal) return signal;
  const d = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  const order = idOf(d['orderId']);
  if (order) return { pathname: '/waiter/order/[id]', params: { id: order } };
  if (idOf(d['callId'])) return { pathname: manager ? '/control' : '/waiter' };
  if (idOf(d['reservationId']) && !manager) return { pathname: '/waiter/bron' };
  return null;
}

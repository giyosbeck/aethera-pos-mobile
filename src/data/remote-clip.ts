import { call, createHttpTransport } from './http';
import { remoteHeaders, restaurantBase, type RemoteSaved } from './remote';
import { readManifest, type ClipManifest } from './signal';

/**
 * Camera GIFs for a remote manager (contract «Images and GIFs»): the alert's `clip_url` points into the restaurant LAN,
 * so it is never opened remotely. pos-cloud fetches the series through the agent instead:
 *   `GET …/r/<rid>/alerts/<alert_id>?date=DAY` → `{ alert, manifest }` (manifest = the parsed series or null = no GIF yet)
 *   `GET …/r/<rid>/alerts/<alert_id>/file?date=DAY&name=<gif>` → the GIF (first open up to ~45 s; 429 `clip_busy`).
 */

/** The first open waits for the agent to pull the series off the camera Mac: well past the JSON calls' timeout. */
export const CLIP_TIMEOUT_MS = 60_000;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const GIF = /^[\w.-]{1,140}\.gif$/;

/** The relayed manifest; anything this app cannot read → null (the page says «no GIF yet», no guess). */
export function parseRemoteManifest(raw: unknown): ClipManifest | null {
  const m = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  return m ? readManifest(m, (name) => GIF.test(name)) : null;
}

export async function fetchRemoteClip(remote: Pick<RemoteSaved, 'token' | 'deviceId'>, restaurantId: string, alertId: string, day: string) {
  if (!DAY.test(day)) return null;
  const transport = createHttpTransport(restaurantBase(restaurantId), CLIP_TIMEOUT_MS, remoteHeaders(remote));
  const body = await call<{ manifest?: unknown } | null>(transport, {}, 'GET', `/alerts/${encodeURIComponent(alertId)}?date=${day}`);
  return parseRemoteManifest(body?.manifest);
}

/** One minute's GIF through the cloud, with the session's headers (for the Image source). Null for a name it must not send. */
export function remoteGifSource(remote: Pick<RemoteSaved, 'token' | 'deviceId'>, restaurantId: string, alertId: string, day: string, name: string) {
  if (!DAY.test(day) || !GIF.test(name)) return null;
  const query = `date=${day}&name=${encodeURIComponent(name)}`;
  return { uri: `${restaurantBase(restaurantId)}/alerts/${encodeURIComponent(alertId)}/file?${query}`, headers: remoteHeaders(remote) };
}

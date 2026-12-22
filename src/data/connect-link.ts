/** Where the kassa server lives on the LAN. */
export type ServerAddress = { host: string; port: number };
export type ConnectLink = ServerAddress & { code: string };

export const DEFAULT_PORT = 7070;

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const HOSTNAME = /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,62})(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,62}))*$/;

/** Digits and dots must be a full IPv4 (a typo like `192.168.1` is not a hostname); names need a letter. */
const validHost = (host: string) => (/^[\d.]+$/.test(host) ? IPV4.test(host) : HOSTNAME.test(host) && /[a-z]/i.test(host));
const validPort = (port: number) => Number.isInteger(port) && port > 0 && port < 65536;

/** Splits `a=1&b=2` without URLSearchParams (Hermes' URL support is partial). */
function parseQuery(query: string): Record<string, string> {
  return Object.fromEntries(
    query
      .split('&')
      .filter(Boolean)
      .map((pair) => {
        const [k, ...rest] = pair.split('=');
        return [decodeURIComponent(k ?? ''), decodeURIComponent(rest.join('='))];
      }),
  );
}

/** The kassa QR: `aethera-pos://connect?host=<ip>&port=7070&code=<6 digits>`. Anything else → null. */
export function parseConnectLink(raw: string): ConnectLink | null {
  const text = raw.trim();
  const match = /^aethera-pos:\/\/connect\/?\?(.*)$/i.exec(text);
  if (!match) return null;
  const query = parseQuery(match[1] ?? '');
  const host = (query.host ?? '').trim();
  const port = query.port ? Number(query.port) : DEFAULT_PORT;
  const code = (query.code ?? '').trim();
  if (!validHost(host) || !validPort(port) || !/^\d{6}$/.test(code)) return null;
  return { host, port, code };
}

/** What a person types: `192.168.1.10` or `192.168.1.10:7070` (an `http://` prefix is forgiven). */
export function parseManualAddress(raw: string): ServerAddress | null {
  const text = raw.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const [host = '', portText] = text.split(':');
  const port = portText === undefined || portText === '' ? DEFAULT_PORT : Number(portText);
  if (!validHost(host) || !validPort(port)) return null;
  return { host, port };
}

export const baseUrlOf = ({ host, port }: ServerAddress) => `http://${host}:${port}`;

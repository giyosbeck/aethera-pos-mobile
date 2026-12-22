import type { ApiErrorBody, HttpRequest, HttpResponse } from './contract';

/** A request that reached the server and got an error status (`{error:{code,message}}` per the contract). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly body: ApiErrorBody | null;

  constructor(status: number, body: ApiErrorBody | null) {
    super(body?.error.message ?? `HTTP ${status}`);
    this.status = status;
    this.code = body?.error.code ?? `http_${status}`;
    this.body = body;
  }
}

/** The server did not answer (Wi-Fi down, kassa off, wrong IP, timeout). */
export class NetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NetworkError';
  }
}

export type Transport = (req: HttpRequest) => Promise<HttpResponse>;

/** Every LAN call gives up after this long, so a dead Wi-Fi shows the offline banner instead of hanging. */
export const REQUEST_TIMEOUT_MS = 4000;

const isErrorBody = (value: unknown): value is ApiErrorBody =>
  typeof value === 'object' && value !== null && 'error' in value && typeof (value as ApiErrorBody).error?.code === 'string';

/** Plain HTTP on the restaurant LAN: `http://<kassa-ip>:<port>`. */
export function createLanTransport(baseUrl: string, timeoutMs = REQUEST_TIMEOUT_MS): Transport {
  return createHttpTransport(baseUrl, timeoutMs, {});
}

/** JSON over fetch to `baseUrl` + path; `fixed` headers go on every request and win over a per-call one (the remote session's own). */
export function createHttpTransport(baseUrl: string, timeoutMs: number, fixed: Readonly<Record<string, string>>): Transport {
  return async (req) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${baseUrl}${req.path}`, {
        method: req.method,
        headers: {
          Accept: 'application/json',
          ...(req.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...req.headers,
          ...fixed,
        },
        body: req.body !== undefined ? JSON.stringify(req.body) : undefined,
        signal: controller.signal,
      });
      const text = await response.text();
      return { status: response.status, body: text ? (JSON.parse(text) as unknown) : null };
    } catch (error) {
      throw new NetworkError(error instanceof Error ? error.message : String(error));
    } finally {
      clearTimeout(timer);
    }
  };
}

export type Auth = { device?: string | null; token?: string | null };

/** Sends one request with the device and staff headers; non-2xx becomes an ApiError. */
export async function call<T>(transport: Transport, auth: Auth, method: HttpRequest['method'], path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {
    ...(auth.device ? { 'X-Device': auth.device } : {}),
    ...(auth.token ? { Authorization: `Bearer ${auth.token}` } : {}),
  };
  const response = await transport({ method, path, headers, body });
  if (response.status >= 200 && response.status < 300) return response.body as T;
  throw new ApiError(response.status, isErrorBody(response.body) ? response.body : null);
}

export const isApiError = (error: unknown, code?: string): error is ApiError =>
  error instanceof ApiError && (code === undefined || error.code === code);

export const isNetworkError = (error: unknown): error is NetworkError => error instanceof NetworkError;

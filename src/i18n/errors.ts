import { isApiError, isNetworkError } from '@/data/http';

import type { Key } from './dictionary';

type T = (key: Key, params?: Record<string, string | number>) => string;

/** A request failure as one sentence for the person holding the phone. The server's own (Uzbek) message wins. */
export function messageOf(error: unknown, t: T): string {
  if (isNetworkError(error)) return t('error.network');
  if (isApiError(error)) return error.message;
  return t('error.generic', { message: error instanceof Error ? error.message : String(error) });
}

/**
 * The phone sign-in's failures: 401 `login_invalid` → «Telefon raqami yoki PIN notoʻgʻri»; 429 → the kassa's own text
 * (it says how long to wait); 403 `lan_only` → join the restaurant Wi-Fi. A 404 (older kassa) is handled by the screen.
 */
export function signInMessageOf(error: unknown, t: T): string {
  if (isApiError(error) && error.status === 401) return t('signin.wrong');
  if (isApiError(error) && error.status === 403 && error.code === 'lan_only') return t('signin.wifi');
  return messageOf(error, t);
}

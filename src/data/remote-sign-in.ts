import { isApiError, isNetworkError } from './http';
import type { LoginOutcome } from './remote';

/**
 * The remote sign-in as a pure state machine (the screen only renders it and runs the calls):
 *   form ──submit──▶ form(busy) ──200──▶ done
 *                               └─202──▶ otp ──verify──▶ otp(busy) ──200──▶ done
 *                                          ◀──resend (after RESEND_AFTER_MS: login again → a new challenge and code)
 * Phone and PIN never live here (the screen keeps them in memory only, for the resend).
 */

/** The cloud's OTP lives 5 minutes (contract); counted from when this phone got the challenge, not the phone clock. */
export const OTP_TTL_MS = 5 * 60_000;
/** «Kodni qayta yuborish» opens after this (a resend is a new login: a new challenge, the old code dies). */
export const RESEND_AFTER_MS = 60_000;
/** The cloud kills a challenge after 5 wrong codes: then only a new login helps. */
export const OTP_TRIES = 5;
/** 429 `locked` without `retry_after_s`: the contract's 15 minutes. */
const DEFAULT_LOCK_S = 15 * 60;

/**
 * Why the last step failed. `code` picks the wording (`login_failed`, `locked`, `network`, `otp_wrong`, `otp_expired`,
 * `otp_tries` or any other code of the cloud, shown with its own Uzbek `message`); `until`: a lock's end.
 */
export type Problem = { code: string; message: string | null; until?: number };

export type SignInState =
  | { step: 'form'; busy: boolean; problem: Problem | null }
  | { step: 'otp'; challenge: string; sentAt: number; wrong: number; busy: 'verify' | 'resend' | null; problem: Problem | null }
  | { step: 'done' };

export type SignInEvent =
  | { type: 'submit' }
  | { type: 'verify' }
  | { type: 'resend' }
  | { type: 'back' }
  | { type: 'answer'; outcome: LoginOutcome; now: number }
  /** The Telegram code was accepted (the session is stored by the caller). */
  | { type: 'verified' }
  | { type: 'failed'; error: unknown; now: number };

export const START: SignInState = { step: 'form', busy: false, problem: null };

const retryAfterS = (body: unknown): number | null => {
  const b = body as { retry_after_s?: unknown; error?: { retry_after_s?: unknown } } | null;
  const value = b?.retry_after_s ?? b?.error?.retry_after_s;
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
};

/** A failed login / OTP call as a `Problem`; the cloud's own message is kept for every code it sends. */
export function problemOf(error: unknown, now: number): Problem {
  if (isNetworkError(error)) return { code: 'network', message: null };
  if (!isApiError(error)) return { code: 'other', message: error instanceof Error ? error.message : String(error) };
  if (error.status === 429) {
    // Contract [14:16]: every 429 says how long (`retry_after_s`); a lock or the code limit without it → 15 min.
    const wait = retryAfterS(error.body) ?? (error.code === 'locked' || error.code === 'otp_limit' ? DEFAULT_LOCK_S : null);
    return wait ? { code: error.code, message: error.message, until: now + wait * 1000 } : { code: error.code, message: error.message };
  }
  if (error.status === 410) return { code: 'otp_expired', message: error.message };
  return { code: error.code, message: error.message };
}

/** The form is closed while a lock runs (the cloud would only say «locked» again). */
export const lockedFor = (state: SignInState, now: number): number =>
  state.step === 'form' && state.problem?.until ? Math.max(0, state.problem.until - now) : 0;

/** Milliseconds until «Kodni qayta yuborish» opens (0 = open now). */
export const resendIn = (state: SignInState, now: number): number =>
  state.step === 'otp' ? Math.max(0, state.sentAt + RESEND_AFTER_MS - now) : 0;

/** Milliseconds the code still lives (0 = expired: only a resend helps). */
export const codeLeft = (state: SignInState, now: number): number =>
  state.step === 'otp' ? Math.max(0, state.sentAt + OTP_TTL_MS - now) : 0;

/** One step of the sign-in. Events that do not fit the state (a double tap, a late answer) change nothing. */
export function signInStep(state: SignInState, event: SignInEvent): SignInState {
  switch (event.type) {
    case 'submit':
      return state.step === 'form' && !state.busy ? { step: 'form', busy: true, problem: null } : state;
    case 'verify':
      return state.step === 'otp' && !state.busy ? { ...state, busy: 'verify', problem: null } : state;
    case 'resend':
      return state.step === 'otp' && !state.busy ? { ...state, busy: 'resend', problem: null } : state;
    case 'back':
      return state.step === 'otp' && !state.busy ? START : state;
    case 'verified':
      return state.step === 'otp' && state.busy === 'verify' ? { step: 'done' } : state;
    case 'answer': {
      const sending = (state.step === 'form' && state.busy) || (state.step === 'otp' && state.busy === 'resend');
      if (!sending) return state;
      if (event.outcome.kind === 'session') return { step: 'done' };
      return { step: 'otp', challenge: event.outcome.challenge, sentAt: event.now, wrong: 0, busy: null, problem: null };
    }
    case 'failed':
      return failed(state, problemOf(event.error, event.now));
  }
}

function failed(state: SignInState, problem: Problem): SignInState {
  if (state.step === 'form') return state.busy ? { step: 'form', busy: false, problem } : state;
  if (state.step !== 'otp' || !state.busy) return state;
  if (state.busy === 'resend') {
    // The new login itself was refused (PIN changed meanwhile, locked…): start over with the reason. A dropped
    // connection keeps the code screen: the old code may still work.
    return problem.code === 'network' ? { ...state, busy: null, problem } : { step: 'form', busy: false, problem };
  }
  // A wait (10 wrong codes → 1 h lock, …): back to the form, which stays shut with the countdown.
  if (problem.until) return { step: 'form', busy: false, problem };
  if (problem.code === 'otp_wrong') {
    const wrong = state.wrong + 1;
    return wrong >= OTP_TRIES
      ? { step: 'form', busy: false, problem: { code: 'otp_tries', message: null } }
      : { ...state, busy: null, wrong, problem };
  }
  // The cloud says the code died (even if this phone's count says otherwise): open the resend at once.
  if (problem.code === 'otp_expired') return { ...state, busy: null, sentAt: Math.min(state.sentAt, -OTP_TTL_MS), problem };
  return { ...state, busy: null, problem };
}

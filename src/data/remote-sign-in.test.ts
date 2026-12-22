import { ApiError, NetworkError } from './http';
import { codeLeft, lockedFor, OTP_TTL_MS, RESEND_AFTER_MS, resendIn, signInStep, START, type SignInEvent, type SignInState } from './remote-sign-in';

const err = (status: number, code: string, extra: Record<string, unknown> = {}) =>
  new ApiError(status, { error: { code, message: `${code} (uz)` }, ...extra } as never);
const session = { kind: 'session' as const, session: { token: 't', expiresAt: null, user: { id: 'u', name: 'N', role: 'superadmin' as const }, restaurants: [] } };
const run = (events: SignInEvent[], from: SignInState = START) => events.reduce(signInStep, from);
const T0 = 1_000_000;
const toOtp = (challenge = 'c1', now = T0) => run([{ type: 'submit' }, { type: 'answer', outcome: { kind: 'otp', challenge }, now }]);

describe('remote sign-in: phone + PIN', () => {
  it('signs a trusted phone straight in (200)', () => {
    expect(run([{ type: 'submit' }, { type: 'answer', outcome: session, now: T0 }])).toEqual({ step: 'done' });
  });

  it('asks a new phone for the Telegram code (202) and starts the clocks from when it arrived', () => {
    const s = toOtp();
    expect(s).toMatchObject({ step: 'otp', challenge: 'c1', wrong: 0, busy: null });
    expect(codeLeft(s, T0)).toBe(OTP_TTL_MS);
    expect(resendIn(s, T0 + 10_000)).toBe(RESEND_AFTER_MS - 10_000);
  });

  it('ignores a second tap while the first login is on its way (one request, not two)', () => {
    const busy = run([{ type: 'submit' }]);
    expect(signInStep(busy, { type: 'submit' })).toBe(busy);
  });

  it('shows a wrong PIN or a non-remote role as one answer (the cloud does not tell them apart)', () => {
    const s = run([{ type: 'submit' }, { type: 'failed', error: err(401, 'login_failed'), now: T0 }]);
    expect(s).toEqual({ step: 'form', busy: false, problem: { code: 'login_failed', message: 'login_failed (uz)' } });
  });

  it('closes the form for the lock the cloud gives, then opens it again', () => {
    const s = run([{ type: 'submit' }, { type: 'failed', error: err(429, 'locked', { retry_after_s: 900 }), now: T0 }]);
    expect(lockedFor(s, T0)).toBe(900_000);
    expect(lockedFor(s, T0 + 900_000)).toBe(0);
  });

  it('shuts the form for the code limit too (3 codes per 15 min, contract [14:16]), with the cloud\u2019s wait', () => {
    const s = run([{ type: 'submit' }, { type: 'failed', error: err(429, 'otp_limit', { retry_after_s: 420 }), now: T0 }]);
    expect(s).toMatchObject({ step: 'form', problem: { code: 'otp_limit', until: T0 + 420_000 } });
    expect(lockedFor(s, T0 + 60_000)).toBe(360_000);
  });

  it('reads retry_after_s from inside the error too, and never invents a wait for a 429 that gives none', () => {
    const inner = new ApiError(429, { error: { code: 'rate_limited', message: 'm', retry_after_s: 30 } } as never);
    expect(lockedFor(run([{ type: 'submit' }, { type: 'failed', error: inner, now: T0 }]), T0)).toBe(30_000);
    const bare = run([{ type: 'submit' }, { type: 'failed', error: err(429, 'rate_limited'), now: T0 }]);
    expect(lockedFor(bare, T0)).toBe(0);
  });

  it('keeps the cloud’s own words for the PIN rules it enforces (too short, still the given one, no Telegram)', () => {
    for (const code of ['pin_too_short', 'pin_initial', 'no_telegram']) {
      const s = run([{ type: 'submit' }, { type: 'failed', error: err(403, code), now: T0 }]);
      expect(s).toMatchObject({ step: 'form', problem: { code, message: `${code} (uz)` } });
    }
  });

  it('says «no internet» on a dropped connection, not «wrong PIN»', () => {
    const s = run([{ type: 'submit' }, { type: 'failed', error: new NetworkError('offline'), now: T0 }]);
    expect(s).toMatchObject({ step: 'form', problem: { code: 'network' } });
  });
});

describe('remote sign-in: the Telegram code', () => {
  it('signs in on the right code', () => {
    expect(run([{ type: 'verify' }, { type: 'verified' }], toOtp())).toEqual({ step: 'done' });
  });

  it('lets the person retry a wrong code, and starts over after the 5th (the cloud killed the challenge)', () => {
    let s = toOtp();
    for (let i = 1; i <= 4; i += 1) {
      s = run([{ type: 'verify' }, { type: 'failed', error: err(400, 'otp_wrong'), now: T0 }], s);
      expect(s).toMatchObject({ step: 'otp', wrong: i, problem: { code: 'otp_wrong' } });
    }
    s = run([{ type: 'verify' }, { type: 'failed', error: err(400, 'otp_wrong'), now: T0 }], s);
    expect(s).toMatchObject({ step: 'form', problem: { code: 'otp_tries' } });
  });

  it('opens the resend at once when the cloud says the code expired', () => {
    const s = run([{ type: 'verify' }, { type: 'failed', error: err(410, 'otp_expired'), now: T0 + 5000 }], toOtp());
    expect(s).toMatchObject({ step: 'otp', problem: { code: 'otp_expired' } });
    expect(resendIn(s, T0 + 5000)).toBe(0);
    expect(codeLeft(s, T0 + 5000)).toBe(0);
  });

  it('resends with a new challenge, new clocks and a fresh count of wrong codes', () => {
    let s = run([{ type: 'verify' }, { type: 'failed', error: err(400, 'otp_wrong'), now: T0 }], toOtp('c1'));
    s = run([{ type: 'resend' }, { type: 'answer', outcome: { kind: 'otp', challenge: 'c2' }, now: T0 + RESEND_AFTER_MS }], s);
    expect(s).toMatchObject({ step: 'otp', challenge: 'c2', wrong: 0, sentAt: T0 + RESEND_AFTER_MS, problem: null });
  });

  it('starts over when the resend itself is refused (PIN changed or locked meanwhile), keeps the code on a dropped line', () => {
    const refused = run([{ type: 'resend' }, { type: 'failed', error: err(401, 'login_failed'), now: T0 }], toOtp());
    expect(refused).toMatchObject({ step: 'form', problem: { code: 'login_failed' } });
    const dropped = run([{ type: 'resend' }, { type: 'failed', error: new NetworkError('x'), now: T0 }], toOtp('c1'));
    expect(dropped).toMatchObject({ step: 'otp', challenge: 'c1', problem: { code: 'network' } });
  });

  it('leaves the code screen for a lock (10 wrong codes in an hour \u2192 1 h): the form stays shut until it ends', () => {
    const s = run([{ type: 'verify' }, { type: 'failed', error: err(429, 'locked', { retry_after_s: 3600 }), now: T0 }], toOtp());
    expect(s).toMatchObject({ step: 'form', busy: false, problem: { code: 'locked' } });
    expect(lockedFor(s, T0)).toBe(3_600_000);
  });

  it('goes back to the form only when nothing is on its way', () => {
    const busy = run([{ type: 'verify' }], toOtp());
    expect(signInStep(busy, { type: 'back' })).toBe(busy);
    expect(signInStep(toOtp(), { type: 'back' })).toEqual(START);
  });

  it('ignores a late login answer after the person went back (no jump to a stale code screen)', () => {
    const back = signInStep(toOtp(), { type: 'back' });
    expect(signInStep(back, { type: 'answer', outcome: { kind: 'otp', challenge: 'late' }, now: T0 })).toBe(back);
  });
});

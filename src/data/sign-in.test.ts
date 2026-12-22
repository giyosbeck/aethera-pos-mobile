import { signInMessageOf } from '../i18n/errors';
import { uz, type Key } from '../i18n/dictionary';

import { authActionOf } from './auth-errors';
import type { Staff } from './contract';
import { ApiError, NetworkError } from './http';
import { normalizePhone } from './phone';
import { pinSheetMode } from './pin-change';
import { allowedSegments, routeFor } from './route';
import { EMPTY } from './session-store';
import { staffBody, staffPhoneOk, type StaffDraft } from './staff';

const apiError = (status: number, code: string) => new ApiError(status, { error: { code, message: code } });
const manager = (extra: Partial<Staff> = {}): Staff => ({ id: 's1', name: 'Ali', role: 'manager', ...extra });

describe('phone number as the kassa stores it (last 9 digits)', () => {
  it('accepts the ways people write an Uzbek number and keeps the 9 digits after +998', () => {
    for (const raw of ['+998 90 123 45 67', '998901234567', '90 123-45-67', '(90) 123.45.67', '901234567', ' 901234567 ']) {
      expect(normalizePhone(raw)).toBe('901234567');
    }
  });

  it('refuses what the kassa would answer 400 for: too short, too long, letters', () => {
    expect(normalizePhone('90123456')).toBeNull();
    expect(normalizePhone('1234567890123456')).toBeNull();
    expect(normalizePhone('90 123 45 6x')).toBeNull();
    expect(normalizePhone('')).toBeNull();
  });
});

describe('routes while not connected', () => {
  it('lets the sign-in and the pairing screen («Boshqa usul») both stay up', () => {
    expect(routeFor(EMPTY)).toBe('connect');
    expect(allowedSegments('connect')).toEqual(['connect', 'pair', 'remote']);
    // Pairing is only for a phone without a kassa: once paired the PIN screen takes over.
    expect(allowedSegments('login')).toEqual(['login']);
  });

  it('remembers no last kassa on a fresh install', () => {
    expect(EMPTY.lastServer).toBeNull();
  });
});

describe('what a failed request does to the session', () => {
  const signedIn = { staffToken: 't1', staff: manager() };

  it('never treats the phone sign-in’s wrong number/PIN (401 login_invalid) as a dead session', () => {
    expect(authActionOf(apiError(401, 'login_invalid'), signedIn)).toBeNull();
    expect(authActionOf(apiError(401, 'login_invalid'), { staffToken: null, staff: null })).toBeNull();
  });

  it('keeps the old 401 handling: unknown device re-pairs, a dead token asks for the PIN again', () => {
    expect(authActionOf(apiError(401, 'device_unknown'), signedIn)).toBe('repair');
    expect(authActionOf(apiError(401, 'token_invalid'), signedIn)).toBe('signout');
    expect(authActionOf(apiError(401, 'token_invalid'), { staffToken: null, staff: null })).toBeNull();
  });

  it('turns 403 pin_change_required from any request into the mandatory PIN change, once', () => {
    expect(authActionOf(apiError(403, 'pin_change_required'), signedIn)).toBe('pinRequired');
    // Already mandatory: no second update (every poll answers 403 until the PIN changes).
    expect(authActionOf(apiError(403, 'pin_change_required'), { staffToken: 't1', staff: manager({ must_change_pin: true }) })).toBeNull();
    expect(authActionOf(apiError(403, 'forbidden'), signedIn)).toBeNull();
    expect(authActionOf(new NetworkError('down'), signedIn)).toBeNull();
  });

  it('opens the mandatory sheet over the soft reminder, and nothing once the PIN is changed', () => {
    expect(pinSheetMode(manager({ pin_initial: true, must_change_pin: true }), 't1', null)).toBe('mandatory');
    // «Keyinroq» never skips the mandatory sheet.
    expect(pinSheetMode(manager({ pin_initial: true, must_change_pin: true }), 't1', 't1')).toBe('mandatory');
    expect(pinSheetMode(manager({ pin_initial: true, must_change_pin: false }), 't1', null)).toBe('reminder');
    expect(pinSheetMode(manager({ pin_initial: false, must_change_pin: false }), 't1', null)).toBeNull();
    expect(pinSheetMode(manager({ must_change_pin: true }), null, null)).toBeNull();
  });
});

describe('Xodimlar: the sign-in phone is write-only', () => {
  const draft = (phone: string): StaffDraft => ({ id: 's2', name: ' Vali ', role: 'waiter', station: 'bar', pin: '', active: true, phone });

  it('leaves the phone key out when the field is empty, so the kassa keeps the stored number', () => {
    const body = staffBody(draft('  '));
    expect('phone' in body).toBe(false);
    expect(body).toEqual({ name: 'Vali', role: 'waiter', station: null, pin: '', active: true });
  });

  it('sends a typed number as the kassa’s 9 digits, and blocks a malformed one', () => {
    expect(staffBody(draft('+998 90 123 45 67')).phone).toBe('901234567');
    expect(staffPhoneOk('')).toBe(true);
    expect(staffPhoneOk('90 123 45 67')).toBe(true);
    expect(staffPhoneOk('90 123')).toBe(false);
  });
});

describe('sign-in error texts', () => {
  const t = (key: Key) => uz[key];

  it('says «wrong number or PIN» for 401, the kassa’s own wait text for 429, and Wi-Fi for lan_only', () => {
    expect(signInMessageOf(apiError(401, 'login_invalid'), t)).toBe('Telefon raqami yoki PIN notoʻgʻri');
    const locked = new ApiError(429, { error: { code: 'too_many_attempts', message: 'Koʻp urinish: 5 daqiqa kuting' } });
    expect(signInMessageOf(locked, t)).toBe('Koʻp urinish: 5 daqiqa kuting');
    expect(signInMessageOf(apiError(403, 'lan_only'), t)).toBe('Restoran Wi-Fiʼsiga ulaning');
    expect(signInMessageOf(new NetworkError('timeout'), t)).toBe(uz['error.network']);
  });
});

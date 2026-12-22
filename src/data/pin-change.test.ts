import type { Staff } from './contract';
import { pinChangeSupported, pinDraftProblem, remindPin } from './pin-change';

const waiter = (pin_initial?: boolean): Staff => ({ id: 's1', name: 'Ali', role: 'waiter', ...(pin_initial === undefined ? {} : { pin_initial }) });
const manager = (pin_initial?: boolean): Staff => ({ ...waiter(pin_initial), role: 'manager' });

describe('own PIN change (Sinov 2026-12-20)', () => {
  it('is offered only where the kassa sends pin_initial — an older kassa (Namuna) shows nothing', () => {
    expect(pinChangeSupported(waiter())).toBe(false);
    expect(pinChangeSupported(null)).toBe(false);
    expect(pinChangeSupported(waiter(true))).toBe(true);
    // Already changed: the item stays in Sozlamalar, only the reminder stops.
    expect(pinChangeSupported(waiter(false))).toBe(true);
  });

  it('reminds a manager while the PIN is the given one, and «Keyinroq» lasts only until the next sign-in', () => {
    expect(remindPin(manager(true), 'tok-1', null)).toBe(true);
    expect(remindPin(manager(true), 'tok-1', 'tok-1')).toBe(false);
    expect(remindPin(manager(true), 'tok-2', 'tok-1')).toBe(true);
    expect(remindPin(manager(false), 'tok-1', null)).toBe(false);
    expect(remindPin(manager(), 'tok-1', null)).toBe(false);
    expect(remindPin(manager(true), null, null)).toBe(false);
  });

  it('never asks a waiter or cook (PIN = phone\'s last 4, no prompt); asks a cashier, whose PIN is random (money)', () => {
    expect(remindPin(waiter(true), 'tok-1', null)).toBe(false);
    expect(remindPin({ ...waiter(true), role: 'cook' }, 'tok-1', null)).toBe(false);
    expect(remindPin({ ...waiter(true), role: 'cashier' }, 'tok-1', null)).toBe(true);
    expect(remindPin({ ...waiter(true), role: 'admin' }, 'tok-1', null)).toBe(true);
  });

  it('checks the new PIN like the kassa does before sending', () => {
    expect(pinDraftProblem('2345', '123', '123')).toBe('short');
    expect(pinDraftProblem('2345', '123456789', '123456789')).toBe('short');
    expect(pinDraftProblem('2345', '12a4', '12a4')).toBe('short');
    expect(pinDraftProblem('2345', '7788', '7789')).toBe('mismatch');
    expect(pinDraftProblem('2345', '2345', '2345')).toBe('same');
    expect(pinDraftProblem('2345', '778899', '778899')).toBeNull();
  });
});

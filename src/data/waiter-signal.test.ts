import type { Table, TablesResponse } from './contract';
import { minutesOf, rememberSeating, seatedBefore, tableNamed, waitOf } from './waiter-signal';

/**
 * What a waiter's page of «ofitsiant kelmadi» may say (PM 2026-12-26: «if the waiting is already over, say so instead of
 * a stale warning»). It must never tell a waiter that guests wait when a colleague is there, nor the other way round.
 */
const MIN = 60_000;
const at = Date.parse('2026-12-26T14:00:00+05:00');
const iso = (time: number) => new Date(time).toISOString();
const table = (openedAt: number | null): Table =>
  ({
    id: 't', name: 'Stol 5', seats: 4,
    open_order: openedAt === null ? null : { id: 'o', total: 0, waiter_id: 'w', waiter_name: 'Malika', opened_at: iso(openedAt) },
  }) as unknown as Table;

it('is over once a bill was opened at the table after the message, however fresh the message is', () => {
  expect(waitOf(table(at + MIN), at, null, at + 2 * MIN)).toEqual({ state: 'came' });
});

it('is not over because of a bill older than the message: those guests are the ones nobody came back to', () => {
  expect(waitOf(table(at - 30 * MIN), at, null, at + 2 * MIN)).toEqual({ state: 'waiting', minutes: 2, since: 'message' });
});

it('counts from the seating when this phone heard it, else only from the message', () => {
  expect(waitOf(table(null), at, at - 4 * MIN, at + MIN)).toEqual({ state: 'waiting', minutes: 5, since: 'seated' });
  expect(waitOf(null, at, null, at + 20_000)).toEqual({ state: 'waiting', minutes: 0, since: 'message' });
});

it('stops claiming that guests wait once the message is old', () => {
  expect(waitOf(table(null), at, null, at + 11 * MIN)).toEqual({ state: 'old' });
});

it('takes a seating only of the same table and visit', () => {
  rememberSeating('Stol 5', iso(at - 4 * MIN));
  expect(seatedBefore('Stol 5', at)).toBe(at - 4 * MIN);
  expect(seatedBefore('Stol 6', at)).toBeNull();
  // The next party's message an hour later, and a message from before this seating.
  expect(seatedBefore('Stol 5', at + 60 * MIN)).toBeNull();
  expect(seatedBefore('Stol 5', at - 10 * MIN)).toBeNull();
});

it('finds the table by its name; an unknown one is null, not a crash', () => {
  const tables = { zones: [{ id: 'z', name: 'Zal', sort: 1, tables: [table(null)] }] } as unknown as TablesResponse;
  expect(tableNamed(tables, ' Stol 5 ')?.id).toBe('t');
  expect(tableNamed(tables, 'Stol 9')).toBeNull();
  expect(tableNamed(undefined, 'Stol 5')).toBeNull();
});

it('gives whole minutes, never a negative wait (a phone clock a little behind)', () => {
  expect([minutesOf(59_999), minutesOf(MIN), minutesOf(-5000)]).toEqual([0, 1, 0]);
});

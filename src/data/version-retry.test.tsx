import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { useFeaturesOff, useKassaAtLeast, useStaffDelete } from './version';

/**
 * The Wi-Fi of the hall comes up after the app does: `/v1/health` fails first and is asked again every 10 seconds.
 */
const mockHealth = jest.fn();
jest.mock('./session', () => ({ useSession: () => ({ api: { health: mockHealth }, saved: { server: { host: 'h', port: 1 } } }) }));

const RETRY_MS = 10_000;
const tick = (ms: number) => act(async () => jest.advanceTimersByTimeAsync(ms));

const mount = async () => {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  // Every value the screen was ever drawn with: a blink between two retries is a button that vanishes under a finger.
  const seen: unknown[] = [];
  await renderHook(
    () => {
      const now = { atLeast: useKassaAtLeast('0.1.13'), staffDelete: useStaffDelete(), off: useFeaturesOff() };
      seen.push(now);
      return now;
    },
    { wrapper },
  );
  return seen as { atLeast: boolean | undefined; staffDelete: boolean | undefined; off: ReadonlySet<string> | undefined }[];
};

beforeEach(() => {
  jest.useFakeTimers();
  mockHealth.mockReset();
});
afterEach(() => jest.useRealTimers());

it('keeps what it said after the first failed answer through every retry, so the order’s buttons do not blink', async () => {
  mockHealth.mockImplementation(() => new Promise((_resolve, reject) => setTimeout(() => reject(new Error('x')), 500)));
  const seen = await mount();
  expect(seen.at(-1)).toEqual({ atLeast: undefined, staffDelete: undefined, off: undefined });
  await tick(600);
  expect(seen.at(-1)).toEqual({ atLeast: false, staffDelete: false, off: undefined });

  const answered = seen.length;
  await tick(3 * RETRY_MS);
  expect(mockHealth.mock.calls.length).toBeGreaterThanOrEqual(3);
  for (const value of seen.slice(answered)) expect(value).toEqual({ atLeast: false, staffDelete: false, off: undefined });
});

it('asks again every 10 seconds until the kassa answers, then stops', async () => {
  mockHealth.mockRejectedValueOnce(new Error('x')).mockResolvedValue({ version: '0.1.20', staff_delete: true, features_off: ['bron'] });
  const seen = await mount();
  await tick(0);
  expect(mockHealth).toHaveBeenCalledTimes(1);
  await tick(RETRY_MS - 100);
  expect(mockHealth).toHaveBeenCalledTimes(1);
  await tick(200);
  expect(mockHealth).toHaveBeenCalledTimes(2);
  expect(seen.at(-1)).toEqual({ atLeast: true, staffDelete: true, off: new Set(['bron']) });
  await tick(3 * RETRY_MS);
  expect(mockHealth).toHaveBeenCalledTimes(2);
});

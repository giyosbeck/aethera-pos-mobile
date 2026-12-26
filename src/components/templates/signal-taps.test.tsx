import { render } from '@testing-library/react-native';

import { SignalTaps } from './signal-taps';

/**
 * Ten camera messages a night, each opened from its notification: they piled up, and «orqaga» led through nine old
 * tables (seen on Android, 2026-12-26). A message page gives way to the next one; any other page stays underneath.
 */
const mock = { page: 'waiter', response: null as object | null };
const mockRouter = { push: jest.fn(), replace: jest.fn() };
const mockSaved = {
  staff: { id: 'w1', name: 'Sardor', role: 'waiter' }, mode: 'waiter', staffToken: 's', deviceToken: 'd', server: { host: 'h', port: 1 },
  demo: false, menu: false, remote: null,
};
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useSegments: () => [mock.page] }));
jest.mock('@/data/session', () => ({ useSession: () => ({ loaded: true, saved: mockSaved }) }));
jest.mock('expo-notifications', () => ({
  DEFAULT_ACTION_IDENTIFIER: 'default',
  useLastNotificationResponse: () => mock.response,
  clearLastNotificationResponse: jest.fn(),
}));

const tap = (id: string, table: string) => ({
  actionIdentifier: 'default',
  notification: { request: { identifier: id, content: { data: { alertId: id, table, at: '2026-12-26T12:00:00.000Z' } } } },
});

it('a tapped message replaces the message that is open, and goes over every other page', async () => {
  mock.response = tap('a1', 'Stol 53');
  const app = await render(<SignalTaps />);
  expect(mockRouter.push).toHaveBeenCalledWith(expect.objectContaining({ params: expect.objectContaining({ table: 'Stol 53' }) }));

  mock.page = 'signal';
  mock.response = tap('a2', 'Stol 55');
  await app.rerender(<SignalTaps />);
  expect(mockRouter.replace).toHaveBeenCalledWith(expect.objectContaining({ params: expect.objectContaining({ table: 'Stol 55' }) }));
  expect(mockRouter.push).toHaveBeenCalledTimes(1);

  mock.page = 'waiter'; // back at the tables: the last tap is not opened again
  await app.rerender(<SignalTaps />);
  expect(mockRouter.push).toHaveBeenCalledTimes(1);
  expect(mockRouter.replace).toHaveBeenCalledTimes(1);
});

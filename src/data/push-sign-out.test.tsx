import { act, render } from '@testing-library/react-native';
import { useEffect } from 'react';

import { dropPush } from './push';
import { SessionProvider, useSession } from './session';
import { EMPTY, storeSaved, type Saved } from './session-store';

/**
 * Signing out on the restaurant Wi-Fi ends the kassa session, and with it the pushes. Out of its reach the kassa does
 * not hear about it (the session lives up to 16 h): then the phone itself must stop receiving.
 */
jest.mock('./push', () => ({ dropPush: jest.fn(async () => undefined) }));

const signedIn: Saved = {
  ...EMPTY,
  server: { host: '192.168.1.10', port: 7070 },
  deviceToken: 'dev-1',
  staffToken: 'tok-1',
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  staff: { id: 'stf-1', name: 'Vali', role: 'waiter' },
  mode: 'waiter',
};
type Session = ReturnType<typeof useSession>;
let session: Session;
/** Hands the live session to the test (after each render, as an effect). */
function Probe({ onSession }: { onSession: (s: Session) => void }) {
  const now = useSession();
  useEffect(() => onSession(now));
  return null;
}
const take = (s: Session) => {
  session = s;
};
const open = async (kassa: () => Promise<Response>) => {
  global.fetch = jest.fn(kassa) as typeof fetch;
  await storeSaved(signedIn);
  await render(<SessionProvider><Probe onSession={take} /></SessionProvider>);
  await act(async () => { for (let i = 0; i < 20; i += 1) await Promise.resolve(); });
  expect(session.saved.staffToken).toBe('tok-1');
};
const answer = async () => ({ status: 200, text: async () => '{"ok":true}' }) as Response;
const away = async (): Promise<Response> => { throw new TypeError('Network request failed'); };

beforeEach(() => jest.mocked(dropPush).mockClear());

it.each(['logout', 'forgetServer'] as const)('%s with the kassa in reach leaves the phone registered for the next person', async (how) => {
  await open(answer);
  await act(async () => session[how]());
  expect(session.saved.staffToken).toBeNull();
  expect(dropPush).not.toHaveBeenCalled();
});

it.each(['logout', 'forgetServer'] as const)('%s out of its reach cancels the push token on the phone, and still signs out', async (how) => {
  await open(away);
  await act(async () => session[how]());
  expect(dropPush).toHaveBeenCalledTimes(1);
  expect(session.saved.staffToken).toBeNull();
});

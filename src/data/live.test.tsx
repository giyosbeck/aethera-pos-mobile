import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render } from '@testing-library/react-native';
import { createContext, useCallback, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { authActionOf } from './auth-errors';
import { ApiError } from './http';
import { LiveProvider, useLive } from './live';
import { EMPTY, type Saved } from './session-store';

/**
 * Owner 2026-12-20: once a manager deletes someone, «u odam avtomatik holatda programmadan chiqib ketishi kerak» — and
 * no more notifications may reach that phone. The kassa ends the person's sessions, so the feed's next poll is 401; the
 * app signs the person out (no staff token) and the feed must stop polling there, not keep knocking every 2 s.
 */
type FakeSession = { api: { changes: (since: number) => Promise<unknown> }; saved: Saved; handleAuthError: (error: unknown) => void };
const mockSessionContext = createContext<FakeSession | null>(null);
jest.mock('./session', () => ({ useSession: () => jest.requireActual<typeof import('react')>('react').useContext(mockSessionContext) }));

const signedIn: Saved = {
  ...EMPTY,
  server: { host: '192.168.1.10', port: 7070 },
  deviceToken: 'dev-1',
  staffToken: 'tok-1',
  staff: { id: 'stf-1', name: 'Vali', role: 'waiter' },
  mode: 'waiter',
};

/** The session's own reaction to an auth error (`handleAuthError` → `signedOut`), over a fake `api`. */
function Harness({ changes, children }: { changes: FakeSession['api']['changes']; children?: ReactNode }) {
  const [saved, setSaved] = useState(signedIn);
  const handleAuthError = useCallback(
    (error: unknown) => {
      if (authActionOf(error, saved) === 'signout') setSaved((s) => ({ ...s, staffToken: null, expiresAt: null, staff: null, mode: null }));
    },
    [saved],
  );
  return (
    <mockSessionContext.Provider value={{ api: { changes }, saved, handleAuthError }}>
      <LiveProvider intervalMs={2000}>{children}</LiveProvider>
    </mockSessionContext.Provider>
  );
}

describe('the live feed after the person is deleted', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('stops polling once the kassa answers 401 (sessions ended), so no more alerts reach that phone', async () => {
    let deleted = false;
    const changes = jest.fn(async (since: number) => {
      if (deleted) throw new ApiError(401, { error: { code: 'token_invalid', message: 'Qaytadan PIN bilan kiring' } });
      return { seq: since + 1, events: [] };
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await render(
      <QueryClientProvider client={client}>
        <Harness changes={changes} />
      </QueryClientProvider>,
    );

    await act(async () => {
      await jest.advanceTimersByTimeAsync(4500);
    });
    const whileSignedIn = changes.mock.calls.length;
    expect(whileSignedIn).toBeGreaterThanOrEqual(2);

    deleted = true;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(2500);
    });
    const atTheRefusal = changes.mock.calls.length;
    expect(atTheRefusal).toBe(whileSignedIn + 1);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    expect(changes.mock.calls.length).toBe(atTheRefusal);
    client.clear();
  });
});

/**
 * With the feed alive in the background (APK 1.0.4 keepalive service), coming back to the app asks for a poll right
 * away while one may still be waiting on the kassa. Two requests with the same cursor would hand the same events to
 * the alert hooks twice; one at a time, always.
 */
describe('one poll at a time', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('returning to the app while a poll waits on the kassa does not start a second one', async () => {
    let onChange: ((state: string) => void) | null = null;
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      onChange = listener as (state: string) => void;
      return { remove: () => undefined } as ReturnType<typeof AppState.addEventListener>;
    });
    const answers: ((value: { seq: number; events: [] }) => void)[] = [];
    const changes = jest.fn(() => new Promise<{ seq: number; events: [] }>((resolve) => answers.push(resolve)));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await render(
      <QueryClientProvider client={client}>
        <Harness changes={changes} />
      </QueryClientProvider>,
    );
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10);
    });
    expect(changes).toHaveBeenCalledTimes(1);

    await act(async () => {
      onChange?.('active');
      await jest.advanceTimersByTimeAsync(10);
    });
    expect(changes).toHaveBeenCalledTimes(1);

    await act(async () => {
      answers[0]?.({ seq: 5, events: [] });
      await jest.advanceTimersByTimeAsync(2100);
    });
    expect(changes).toHaveBeenCalledTimes(2);
    client.clear();
  });
});

/**
 * A manager or director on a given PIN gets 403 on every request until the new PIN is set. The kassa did answer, so
 * the page behind the PIN sheet must not say «Aloqa yoʻq. Restoran Wi-Fiʼsini tekshiring» (seen 2026-12-26).
 */
describe('while a new PIN is asked for', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const Online = ({ seen }: { seen: boolean[] }) => {
    seen.push(useLive().online);
    return null;
  };
  function Restricted({ changes, seen }: { changes: FakeSession['api']['changes']; seen: boolean[] }) {
    const [saved, setSaved] = useState<Saved>({ ...signedIn, staff: { id: 'stf-2', name: 'Bekzod', role: 'manager', pin_initial: true } });
    const handleAuthError = useCallback(
      (error: unknown) => {
        if (authActionOf(error, saved) === 'pinRequired') setSaved((s) => ({ ...s, staff: s.staff ? { ...s.staff, must_change_pin: true } : null }));
      },
      [saved],
    );
    return (
      <mockSessionContext.Provider value={{ api: { changes }, saved, handleAuthError }}>
        <LiveProvider intervalMs={2000}>
          <Online seen={seen} />
        </LiveProvider>
      </mockSessionContext.Provider>
    );
  }

  it('asks once, then waits for the new PIN and never calls it a lost connection', async () => {
    const changes = jest.fn(async () => {
      throw new ApiError(403, { error: { code: 'pin_change_required', message: 'Avval yangi PIN-kod oʻrnating' } });
    });
    const seen: boolean[] = [];
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await render(
      <QueryClientProvider client={client}>
        <Restricted changes={changes} seen={seen} />
      </QueryClientProvider>,
    );
    await act(async () => {
      await jest.advanceTimersByTimeAsync(100);
    });
    expect(changes).toHaveBeenCalledTimes(1);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
    });
    expect(changes).toHaveBeenCalledTimes(1);
    expect(seen).not.toContain(false);
    client.clear();
  });
});

/** 2026-12-26, simulator: signed out with the kassa off, the kassa back and found again — the strip still said «Aloqa yoʻq». */
describe('signed out while the connection was lost', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('says nothing about the connection once nobody asks the kassa any more', async () => {
    const changes = jest.fn(async () => {
      throw new Error('network');
    });
    const seen: boolean[] = [];
    const Online = () => {
      seen.push(useLive().online);
      return null;
    };
    const Phone = ({ saved }: { saved: Saved }) => (
      <mockSessionContext.Provider value={{ api: { changes }, saved, handleAuthError: () => undefined }}>
        <LiveProvider intervalMs={2000}>
          <Online />
        </LiveProvider>
      </mockSessionContext.Provider>
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrap = (saved: Saved) => (
      <QueryClientProvider client={client}>
        <Phone saved={saved} />
      </QueryClientProvider>
    );
    const screen = await render(wrap(signedIn));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5000);
    });
    expect(seen.at(-1)).toBe(false);

    await screen.rerender(wrap({ ...signedIn, staffToken: null, staff: null, mode: null }));
    expect(seen.at(-1)).toBe(true);

    const beforeTheNextPerson = seen.length;
    await screen.rerender(wrap({ ...signedIn, staffToken: 'tok-2' }));
    expect(seen.length).toBeGreaterThan(beforeTheNextPerson);
    expect(seen.slice(beforeTheNextPerson)).not.toContain(false);
    client.clear();
  });
});

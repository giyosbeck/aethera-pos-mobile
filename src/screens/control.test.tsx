import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

import { I18nProvider } from '@/i18n';
import { uz } from '@/i18n/dictionary';

import ControlScreen from './control';

/**
 * «Nazorat» in a restaurant without NFC tags (Sinov, owner 2026-12-21): no «Baholar» chip and no guest-call
 * figures, while the camera tab — what they did buy — stays. A restaurant that lists nothing keeps the chip.
 */
const mockHealth = { features_off: [] as string[] };
const mockNone = async () => {
  throw Object.assign(new Error('x'), { status: 500 });
};
const mockApi = {
  health: async () => ({ ok: true, version: '0.1.20', restaurant: 'R', server_time: '', ...mockHealth }),
  dailyReport: mockNone,
  alerts: async () => ({ alerts: [], reports: [], unacked: 0 }),
  ratings: async () => ({ count: 0, low: 0, avg: {}, by_waiter: [], latest: [] }),
  openCalls: async () => ({ calls: [] }),
};
const mockSaved = { staff: { id: 's', name: 'D', role: 'admin' }, server: { host: 'h', port: 1 } };
jest.mock('@/data/session', () => ({ useSession: () => ({ api: mockApi, saved: mockSaved }) }));
jest.mock('@/data/support', () => ({ useSupported: () => false }));
jest.mock('@/data/live', () => ({ useLive: () => ({ online: true }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }) }));

const open = (off: string[]) => {
  mockHealth.features_off = off;
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider>
        <ControlScreen />
      </I18nProvider>
    </QueryClientProvider>,
  );
};

it('has no «Baholar» where the kassa switched ratings off; the camera tab opens', async () => {
  const screen = await open(['calls', 'ratings']);
  await waitFor(() => expect(screen.getByText(uz['control.tabCamera'])).toBeTruthy());
  fireEvent.press(screen.getByText(uz['control.tabCamera']));
  await waitFor(() => expect(screen.getByText(uz['control.noAlerts'])).toBeTruthy());
  expect(screen.queryByText(uz['control.tabRatings'])).toBeNull();
});

it('keeps «Baholar» for a restaurant that switched nothing off', async () => {
  const screen = await open([]);
  await waitFor(() => expect(screen.getByText(uz['control.tabRatings'])).toBeTruthy());
});

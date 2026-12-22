import { render } from '@testing-library/react-native';

import type { DailyReport } from '@/data/contract';
import { I18nProvider } from '@/i18n';
import { uz } from '@/i18n/dictionary';

import { DailyReportView } from './daily-report';

/**
 * Sinov bought no NFC tags (owner 2026-12-21): the director must not see «Mehmon chaqiruvlari» / «Baholar» zeros
 * for something the restaurant does not have. Any other restaurant keeps both.
 */
jest.mock('@/data/stations', () => ({ useStations: () => ({ nameOf: (id: string) => id }) }));

const averages = { overall: null, food: null, service: null, waiter: null };
const report = {
  day: '2026-12-21',
  thresholds: { delivery_late_min: 10, call_late_min: 3 },
  sales: { orders_closed: 0, total: 0, discounts: 0, service: 0, by_method: [], by_waiter: [], open_orders: 0, open_total: 0 },
  stock: { start: 0, to_tables: 0, takeaway: 0, remaining: 0, takeaway_sum: 0, takeaway_cash: 0, sales: 0, sold_out: 0 },
  delivery: { served: 0, avg_sec: null, max_sec: null, late: 0, not_served: 0, by_waiter: [], worst: [] },
  calls: { total: 0, answered: 0, avg_sec: null, max_sec: null, late: 0, open: 0, repeat_rings: 0 },
  ratings: { count: 0, low: 0, avg: averages, by_waiter: [] },
  camera: { total: 4, unacked: 1, alarms: 0, by_kind: [], reports: [] },
  suspicious: { count: 0, void_items: 0, void_sum: 0, station_sale_voids: 0, camera_alarms: 0, discounted_orders: 0, discounts: 0 },
} as unknown as DailyReport;

const show = (off: ReadonlySet<string>) =>
  render(
    <I18nProvider>
      <DailyReportView report={report} onThresholds={() => undefined} off={off} />
    </I18nProvider>,
  );

it('hides guest calls, ratings and the call limit where the kassa switched them off, and keeps the camera', async () => {
  const screen = await show(new Set(['calls', 'ratings']));
  expect(screen.queryByText(uz['report.calls'])).toBeNull();
  expect(screen.queryByText(uz['report.ratings'])).toBeNull();
  expect(screen.queryByText(/chaqiruv/i)).toBeNull();
  expect(screen.getByText(uz['report.camera'])).toBeTruthy();
});

it('keeps both for a restaurant that switched nothing off', async () => {
  const screen = await show(new Set());
  expect(screen.getByText(uz['report.calls'])).toBeTruthy();
  expect(screen.getByText(uz['report.ratings'])).toBeTruthy();
});

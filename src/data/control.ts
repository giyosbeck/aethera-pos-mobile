import type { AlertLevel, CameraAlert, DailyReport, Staff } from './contract';

/** «Nazorat» (camera alerts, guest ratings, the day's reports): the manager and the director only. */
export const canControl = (staff: Staff | null) => staff?.role === 'manager' || staff?.role === 'admin';

/**
 * Camera alerts the manager's list shows: every kind but `table_seated` (Sinov: one per visit, for the waiters'
 * «mehmon oʻtirdi»; dozens a day would bury the signals that need a look). The report still counts them by kind.
 */
export const listedAlerts = (alerts: readonly CameraAlert[]) => alerts.filter((a) => a.kind !== 'table_seated');

/** Local `YYYY-MM-DD`, `offset` days from today (−1 = yesterday): the kassa counts days in the restaurant's time. */
export function localDay(offset = 0, now = Date.now()): string {
  const d = new Date(now);
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset);
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
}

/** Badge tone per alert level: alarm red, warn amber, info grey. */
export const levelTone = (level: AlertLevel) => (level === 'alarm' ? 'danger' : level === 'warn' ? 'warning' : 'neutral');

/** A wait as `m:ss` (delivery, guest calls); `—` when the kassa had nothing to measure (null). */
export function duration(sec: number | null): string {
  if (sec === null) return '—';
  const whole = Math.max(0, Math.round(sec));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/**
 * The kassa's counter sales («Shashlik/somsa sotuvi», kassa 0.1.11) — already inside the day's `total` (and inside the
 * stations' `takeaway_cash`), so shown as «of which», never added to anything. An older kassa sends no keys: no line.
 */
export function counterSales(sales: DailyReport['sales']): { count: number; total: number } | null {
  return sales.counter_sales === undefined ? null : { count: sales.counter_sales, total: sales.counter_total ?? 0 };
}

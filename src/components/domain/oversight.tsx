import { Badge } from '@/components/atoms/badge';
import { Button } from '@/components/atoms/button';
import { Figure } from '@/components/domain/station-sales';
import { Card } from '@/components/molecules/basics';
import { Box, Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import type { Bill, DailyReport, ListedDevice, OrderItem, OtkazRow } from '@/data/contract';
import { counterSales } from '@/data/control';
import { stamp } from '@/data/ombor';
import { canRevoke, knownDeviceKind, serviceChange, type OtkazKind } from '@/data/oversight';
import { clock } from '@/data/sales';
import { useStations } from '@/data/stations';
import { methodLabel, roleLabel, useT, type Key } from '@/i18n';
import type { Tone } from '@/theme';

/** Tier 3: the day's takings on top of «Tushum» — the kassa's own numbers (first page's `summary`). */
export function BillsSummaryCard({ summary }: { summary: DailyReport['sales'] }) {
  const { t, sum } = useT();
  const paid = summary.by_method.filter(([, amount]) => amount > 0);
  const counter = counterSales(summary);
  return (
    <Card gap="sm">
      <Row gap="sm">
        <Figure label={t('bills.total')} value={sum(summary.total)} />
        <Figure label={t('bills.count')} value={summary.orders_closed} />
      </Row>
      {paid.length > 0 ? <Text variant="body">{paid.map(([id, amount]) => `${methodLabel(t, id)} ${sum(amount)}`).join(' · ')}</Text> : null}
      {counter && counter.count > 0 ? (
        <Text variant="footnote" tone="muted">
          {t('report.counter', { n: counter.count, sum: sum(counter.total) })}
        </Text>
      ) : null}
      {summary.discounts > 0 ? (
        <Text variant="footnote" tone="warning">
          {t('bills.discounts', { sum: sum(summary.discounts) })}
        </Text>
      ) : null}
      {summary.by_waiter.map(([name, orders, total]) => (
        <Text key={name} variant="footnote" tone="muted">
          {t('bills.byWaiter', { name, n: orders, sum: sum(total) })}
        </Text>
      ))}
      {summary.open_orders > 0 ? (
        <Text variant="footnote" tone="muted">
          {t('bills.open', { n: summary.open_orders, sum: sum(summary.open_total) })}
        </Text>
      ) : null}
    </Card>
  );
}

/** Tier 3: one closed bill — table, when, who, how it was paid, any discount. Tap = its dishes. */
export function BillCard({ bill, onPress }: { bill: Bill; onPress: () => void }) {
  const { t, sum } = useT();
  return (
    <Card onPress={onPress} accessibilityLabel={t('bills.open1', { table: bill.table })} gap="xxs">
      <Row justify="space-between" align="flex-start" gap="sm">
        <Text variant="headline">{bill.table}</Text>
        <Text variant="headline" tabular>
          {sum(bill.total)}
        </Text>
      </Row>
      <Text variant="footnote" tone="muted">
        {t('bills.line', { time: clock(bill.closed_at), waiter: bill.waiter_name ?? '—', n: bill.guests })}
      </Text>
      <Text variant="footnote">{bill.payments.map((p) => `${methodLabel(t, p.method)} ${sum(p.amount)}`).join(' · ')}</Text>
      {bill.discount > 0 ? (
        <Text variant="footnote" tone="warning">
          {t('bills.discount', { sum: sum(bill.discount), reason: bill.discount_reason ?? '—' })}
        </Text>
      ) : null}
      {bill.receipt_missing ? <Badge label={t('bills.noReceipt')} tone="warning" /> : null}
    </Card>
  );
}

/** Tier 3: a closed bill's dishes (read-only: a paid bill cannot be changed from the phone). */
export function BillDishRow({ item }: { item: OrderItem }) {
  const { t, sum, nameOf } = useT();
  const voided = item.status === 'void';
  return (
    <Row justify="space-between" align="flex-start" gap="sm">
      <Box flex shrink>
        <Text variant="body" tone={voided ? 'faint' : 'default'} strike={voided}>
          {nameOf(item)} × {item.qty}
        </Text>
        {voided ? (
          <Text variant="footnote" tone="danger">
            {t('bills.dishVoided', { reason: item.void_reason ?? '—' })}
          </Text>
        ) : null}
      </Box>
      <Text variant="body" tabular tone={voided ? 'faint' : 'default'}>
        {sum(item.price * item.qty)}
      </Text>
    </Row>
  );
}

const KIND: Record<OtkazKind, { label: Key; tone: Tone }> = {
  cooked: { label: 'otkaz.cooked', tone: 'danger' },
  dish: { label: 'otkaz.dish', tone: 'warning' },
  bill: { label: 'otkaz.bill', tone: 'danger' },
  discount: { label: 'otkaz.discount', tone: 'warning' },
  discountOff: { label: 'otkaz.discountOff', tone: 'neutral' },
  service: { label: 'otkaz.service', tone: 'warning' },
  sale: { label: 'otkaz.sale', tone: 'warning' },
  spisat: { label: 'otkaz.spisat', tone: 'neutral' },
  ombor: { label: 'otkaz.ombor', tone: 'neutral' },
  purchase: { label: 'otkaz.purchase', tone: 'neutral' },
};

/** Tier 3: one «Otkaz» row — what, who, when, how much and why (any field may be missing on an older row). */
export function OtkazCard({ row, kind }: { row: OtkazRow; kind: OtkazKind }) {
  const { t, sum } = useT();
  const service = kind === 'service' ? serviceChange(row) : null;
  const what = [row.name ? (row.qty !== null ? `${row.name} × ${row.qty}` : row.name) : null, row.table ? t('otkaz.table', { table: row.table }) : null]
    .filter((part): part is string => part !== null)
    .join(' · ');
  return (
    <Card gap="xxs">
      <Row justify="space-between" align="center" gap="sm">
        <Badge label={t(KIND[kind].label)} tone={KIND[kind].tone} />
        <Text variant="footnote" tone="muted" tabular>
          {clock(row.at)}
        </Text>
      </Row>
      {what ? <Text variant="headline">{what}</Text> : null}
      {service ? <Text variant="body">{t('otkaz.serviceChange', { from: service.from, to: service.to })}</Text> : null}
      {row.amount !== null && row.amount !== 0 ? (
        <Text variant="body" tabular tone={kind === 'cooked' ? 'danger' : 'default'}>
          {sum(row.amount)}
        </Text>
      ) : null}
      <Text variant="footnote" tone="muted">
        {t('otkaz.by', { name: row.staff_name ?? t('otkaz.kassa') })}
      </Text>
      {row.reason ? <Text variant="callout">{t('otkaz.reason', { reason: row.reason })}</Text> : null}
    </Card>
  );
}

const DEVICE_KIND: Record<NonNullable<ReturnType<typeof knownDeviceKind>>, Key> = {
  phone: 'devices.phone',
  tablet: 'devices.tablet',
  display: 'devices.display',
  kiosk: 'devices.kiosk',
  camera: 'devices.camera',
  menu: 'devices.menu',
};

/** Tier 3: one paired device — what it is, who last signed in on it; «Uzish» on any but the phone in hand. */
export function DeviceCard({ device, busy, onRevoke }: { device: ListedDevice; busy?: boolean; onRevoke: () => void }) {
  const { t } = useT();
  const { nameOf } = useStations();
  const kind = knownDeviceKind(device.kind);
  const login = device.last_login;
  return (
    <Card gap="xs">
      <Row justify="space-between" align="flex-start" gap="sm">
        <Box flex shrink gap="xxs">
          <Text variant="headline">{device.name}</Text>
          <Row gap="xs" wrap>
            <Badge label={kind ? t(DEVICE_KIND[kind]) : device.kind} />
            {device.this_device ? <Badge label={t('devices.thisOne')} tone="success" /> : null}
          </Row>
        </Box>
      </Row>
      {device.station ? (
        <Text variant="footnote" tone="muted">
          {t('devices.station', { station: device.station === 'all' ? t('devices.allStations') : nameOf(device.station) })}
        </Text>
      ) : null}
      <Text variant="footnote" tone="muted">
        {t('devices.paired', { when: stamp(device.created_at) })}
      </Text>
      {login ? (
        <Text variant="footnote" tone={login.active ? 'default' : 'muted'}>
          {t(login.active ? 'devices.loginActive' : 'devices.loginEnded', {
            name: login.staff_name ?? '—',
            role: login.role ? roleLabel(t, login.role) : '—',
            when: stamp(login.at),
          })}
        </Text>
      ) : (
        <Text variant="footnote" tone="muted">
          {t('devices.noLogin')}
        </Text>
      )}
      {canRevoke(device) ? <Button title={t('devices.revoke')} icon="block" size="sm" variant="destructive" loading={busy} onPress={onRevoke} /> : null}
    </Card>
  );
}

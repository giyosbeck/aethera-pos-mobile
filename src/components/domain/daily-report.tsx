import type { ReactNode } from 'react';

import { Button } from '@/components/atoms/button';
import { Figure } from '@/components/domain/station-sales';
import { Card } from '@/components/molecules/basics';
import { Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import type { DailyReport } from '@/data/contract';
import { counterSales, duration } from '@/data/control';
import { clock, stationDay } from '@/data/sales';
import { useStations } from '@/data/stations';
import { methodLabel, useT } from '@/i18n';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <Text variant="section" tone="muted">
        {title}
      </Text>
      {children}
    </Card>
  );
}

const warnIf = (n: number) => (n > 0 ? 'warning' : undefined);

/**
 * Kassa 0.1.13: the day's write-offs and what nobody wrote off («hisobsiz», the cook answers for it). Today's number is
 * live, so it says «hozircha» until the day is over (`final: false`).
 */
function SpisatReport({ spisat, unaccounted }: Pick<DailyReport, 'spisat' | 'unaccounted'>) {
  const { t } = useT();
  const { nameOf } = useStations();
  return (
    <Section title={t('report.spisat')}>
      <Row gap="sm">
        <Figure label={t('report.spisatTotal')} value={spisat?.total ?? 0} />
        {unaccounted ? (
          <Figure
            label={unaccounted.final ? t('report.hisobsiz') : t('report.hisobsizLive')}
            value={unaccounted.total}
            tone={warnIf(unaccounted.total)}
          />
        ) : null}
      </Row>
      {unaccounted?.stations.map((s) => (
        <Text key={s.station} variant="body">
          {t('report.stationSpisat', { station: nameOf(s.station), s: s.spisat, h: s.hisobsiz })}
        </Text>
      ))}
      {spisat?.items.map((w) => (
        <Text key={w.id} variant="footnote" tone={w.voided_at ? 'faint' : 'muted'} strike={w.voided_at !== null}>
          {[t('report.writeoff', { time: clock(w.created_at), name: w.name_uz, n: w.qty, who: w.staff_name }), w.reason].filter(Boolean).join(' · ')}
        </Text>
      ))}
      <Text variant="caption" tone="faint">
        {t('report.hisobsizRule')}
      </Text>
    </Section>
  );
}

/**
 * Tier 3: the director's day (kassa 0.1.6 `GET /v1/reports/daily`) — money, how fast food reached the tables and
 * guests got an answer, ratings, camera and anything suspicious. `onThresholds` only for the director. `off` = the
 * kassa's `features_off`: no guest calls / ratings section where the restaurant does not use them.
 */
export function DailyReportView({ report, onThresholds, off }: { report: DailyReport; onThresholds?: () => void; off?: ReadonlySet<string> }) {
  const { t, sum } = useT();
  const { sales, delivery, calls, ratings, camera, suspicious, stock, thresholds } = report;
  const paid = sales.by_method.filter(([, amount]) => amount > 0);
  const counter = counterSales(sales);

  return (
    <>
      <Section title={t('report.sales')}>
        <Text variant="title" tabular>
          {sum(sales.total)}
        </Text>
        <Text variant="footnote" tone="muted">
          {t('report.total', { n: sales.orders_closed })}
        </Text>
        {counter ? <Text variant="body">{t('report.counter', { n: counter.count, sum: sum(counter.total) })}</Text> : null}
        {paid.length > 0 ? <Text variant="body">{paid.map(([id, amount]) => `${methodLabel(t, id)} ${sum(amount)}`).join(' · ')}</Text> : null}
        {sales.discounts > 0 ? <Text variant="body">{t('report.discounts', { sum: sum(sales.discounts) })}</Text> : null}
        <Text variant="body">{t('report.open', { n: sales.open_orders, sum: sum(sales.open_total) })}</Text>
        {sales.by_waiter.map(([name, orders, amount]) => (
          <Text key={name} variant="footnote" tone="muted">
            {t('report.byWaiter', { name, n: orders, sum: sum(amount) })}
          </Text>
        ))}
      </Section>

      <Section title={t('report.delivery')}>
        <Row gap="sm">
          <Figure label={t('report.served')} value={delivery.served} />
          <Figure label={t('report.avg')} value={duration(delivery.avg_sec)} />
          <Figure label={t('report.late')} value={delivery.late} tone={warnIf(delivery.late)} />
          <Figure label={t('report.notServed')} value={delivery.not_served} tone={warnIf(delivery.not_served)} />
        </Row>
        {delivery.worst.map((w) => (
          <Text key={`${w.table}-${w.item}-${w.ready_at}`} variant="footnote">
            {t('report.worst', { table: w.table, item: w.item, waiter: w.waiter_name ?? '—', time: `${duration(w.sec)} (${clock(w.ready_at)})` })}
          </Text>
        ))}
        {delivery.by_waiter.map((w) => (
          <Text key={w.waiter_id ?? w.waiter_name ?? ''} variant="footnote" tone="muted">
            {t('report.waiterDelivery', { name: w.waiter_name ?? '—', n: w.served, avg: duration(w.avg_sec), late: w.late })}
          </Text>
        ))}
        <Text variant="caption" tone="faint">
          {t('report.lateRule', { min: thresholds.delivery_late_min })}
        </Text>
      </Section>

      {report.order_to_table ? (
        <Section title={t('report.orderToTable')}>
          <Row gap="sm">
            <Figure label={t('report.served')} value={report.order_to_table.served} />
            <Figure label={t('report.avg')} value={duration(report.order_to_table.avg_sec)} />
            <Figure label={t('report.max')} value={duration(report.order_to_table.max_sec)} />
          </Row>
          {report.order_to_table.by_table.slice(0, 5).map((row) => (
            <Text key={row.table} variant="footnote">
              {t('report.slowTable', { table: row.table, n: row.served, avg: duration(row.avg_sec), max: duration(row.max_sec) })}
            </Text>
          ))}
          {report.order_to_table.worst.map((w) => (
            <Text key={`${w.table}-${w.item}-${w.sent_at}`} variant="footnote" tone="muted">
              {t('report.worst', { table: w.table, item: w.item, waiter: w.waiter_name ?? '—', time: `${duration(w.sec)} (${clock(w.sent_at)})` })}
            </Text>
          ))}
        </Section>
      ) : null}

      {off?.has('calls') ? null : (
        <Section title={t('report.calls')}>
          <Row gap="sm">
            <Figure label={t('report.callsTotal')} value={calls.total} />
            <Figure label={t('report.answered')} value={calls.answered} />
            <Figure label={t('report.avg')} value={duration(calls.avg_sec)} />
            <Figure label={t('report.late')} value={calls.late} tone={warnIf(calls.late)} />
          </Row>
          <Text variant="caption" tone="faint">
            {t('report.callsMore', { open: calls.open, repeat: calls.repeat_rings, min: thresholds.call_late_min })}
          </Text>
        </Section>
      )}

      {off?.has('ratings') ? null : (
        <Section title={t('report.ratings')}>
          <Row gap="sm">
            <Figure label={t('report.ratingsCount')} value={ratings.count} />
            <Figure label={t('report.overall')} value={ratings.avg.overall ?? '—'} />
            <Figure label={t('report.low')} value={ratings.low} tone={ratings.low > 0 ? 'danger' : undefined} />
          </Row>
        </Section>
      )}

      <Section title={t('report.camera')}>
        <Row gap="sm">
          <Figure label={t('report.callsTotal')} value={camera.total} />
          <Figure label={t('report.alarms')} value={camera.alarms} tone={camera.alarms > 0 ? 'danger' : undefined} />
          <Figure label={t('report.unacked')} value={camera.unacked} tone={warnIf(camera.unacked)} />
        </Row>
        {camera.reports.map((text) => (
          <Text key={text} variant="body">
            {text}
          </Text>
        ))}
      </Section>

      <Section title={t('report.suspicious')}>
        {suspicious.count === 0 ? (
          <Text variant="body" tone="success">
            {t('report.suspiciousNone')}
          </Text>
        ) : (
          <>
            <Text variant="title" tone="danger" tabular>
              {suspicious.count}
            </Text>
            {suspicious.void_items > 0 ? <Text variant="body">{t('report.voids', { n: suspicious.void_items, sum: sum(suspicious.void_sum) })}</Text> : null}
            {suspicious.station_sale_voids > 0 ? <Text variant="body">{t('report.stationVoids', { n: suspicious.station_sale_voids })}</Text> : null}
            {suspicious.discounted_orders > 0 ? <Text variant="body">{t('report.discounted', { n: suspicious.discounted_orders })}</Text> : null}
            {suspicious.camera_alarms > 0 ? <Text variant="body">{t('report.cameraAlarms', { n: suspicious.camera_alarms })}</Text> : null}
          </>
        )}
      </Section>

      {report.otkaz && report.otkaz.items > 0 ? (
        <Section title={t('report.otkaz')}>
          <Text variant="body" tone="danger">
            {t('report.otkazLine', { qty: report.otkaz.qty, sum: sum(report.otkaz.sum), items: report.otkaz.items })}
          </Text>
        </Section>
      ) : null}

      {stock.start > 0 ? (
        <Section title={t('report.stock')}>
          <Text variant="body">
            {t((stock.otkaz ?? 0) > 0 ? 'report.stockLineOtkaz' : 'report.stockLine', { ...stationDay(stock), soldOut: stock.sold_out })}
          </Text>
        </Section>
      ) : null}

      {report.spisat || report.unaccounted ? <SpisatReport spisat={report.spisat} unaccounted={report.unaccounted} /> : null}

      {onThresholds ? (
        <Button
          title={t(off?.has('calls') ? 'report.thresholdsDelivery' : 'report.thresholds', { delivery: thresholds.delivery_late_min, call: thresholds.call_late_min })}
          variant="ghost"
          onPress={onThresholds}
        />
      ) : (
        <Text variant="caption" tone="faint">
          {t(off?.has('calls') ? 'report.thresholdsDelivery' : 'report.thresholds', { delivery: thresholds.delivery_late_min, call: thresholds.call_late_min })}
        </Text>
      )}
    </>
  );
}

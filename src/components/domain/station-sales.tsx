import { Card } from '@/components/molecules/basics';
import { Box, Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import type { StockItem, StockTotals } from '@/data/contract';
import { countDiff, stationDay } from '@/data/sales';
import { useT } from '@/i18n';

/** Tier 3: one big number with its label, side by side with others in a Row (station day, daily report). */
export function Figure({ label, value, tone }: { label: string; value: number | string; tone?: 'danger' | 'success' | 'warning' }) {
  return (
    <Box flex align="center" gap="xxs">
      <Text variant="title" tabular tone={tone}>
        {value}
      </Text>
      <Text variant="caption" tone="muted" align="center">
        {label}
      </Text>
    </Box>
  );
}

/** Tier 3: the station's day at a glance, in pieces only — there was, sold through the kassa, «otkaz» (if any), left. */
export function StockSummary({ totals }: { totals: StockTotals }) {
  const { t } = useT();
  const day = stationDay(totals);
  return (
    <Card>
      <Row gap="sm">
        <Figure label={t('sales.start')} value={day.start} />
        <Figure label={t('sales.sold')} value={day.sold} />
        {day.otkaz > 0 ? <Figure label={t('sales.otkaz')} value={day.otkaz} tone="danger" /> : null}
        <Figure label={t('sales.remaining')} value={day.remaining} tone={day.remaining > 0 ? 'success' : 'danger'} />
      </Row>
    </Card>
  );
}

/** «Farq: 3 kam» / «Farq: 2 koʻp» / «Farq yoʻq» after the evening count. */
function DiffLine({ diff }: { diff: number }) {
  const { t } = useT();
  const d = countDiff(diff);
  const text = d.kind === 'less' ? t('sales.diffLess', { n: d.n }) : d.kind === 'more' ? t('sales.diffMore', { n: d.n }) : t('sales.diffNone');
  return (
    <Text variant="footnote" tone={d.kind === 'less' ? 'danger' : d.kind === 'more' ? 'warning' : 'success'}>
      {text}
    </Text>
  );
}

/** Tier 3: one dish of the station. Tap = morning «bor son» / another tray (+N) / evening count. */
export function StockRow({ item, onPress }: { item: StockItem; onPress: () => void }) {
  const { t } = useT();
  const empty = item.tracked && (item.remaining ?? 0) <= 0;
  return (
    <Card onPress={onPress} accessibilityLabel={item.name_uz}>
      <Row gap="md">
        <Box flex shrink gap="xxs">
          <Text variant="headline">{item.name_uz}</Text>
          <Text variant="footnote" tone="muted">
            {!item.tracked
              ? t('sales.untracked')
              : (item.otkaz ?? 0) > 0
                ? t('sales.detailOtkaz', { start: item.start, sold: item.to_tables, otkaz: item.otkaz ?? 0 })
                : t('sales.detail', { start: item.start, sold: item.to_tables })}
          </Text>
          {item.counted !== null ? (
            <>
              <Text variant="footnote" tone="muted">
                {t('sales.counted', { n: item.counted })}
              </Text>
              <DiffLine diff={item.diff ?? 0} />
            </>
          ) : null}
        </Box>
        {item.tracked ? (
          <Box align="center">
            <Text variant="hero" tabular tone={empty ? 'danger' : 'default'}>
              {item.remaining ?? 0}
            </Text>
            <Text variant="caption" tone="muted">
              {t('sales.remaining')}
            </Text>
          </Box>
        ) : null}
      </Row>
    </Card>
  );
}

import { Badge } from '@/components/atoms/badge';
import { Button } from '@/components/atoms/button';
import { Card } from '@/components/molecules/basics';
import { Box, Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import type { CameraAlert, RatingsSummary } from '@/data/contract';
import { levelTone } from '@/data/control';
import { clock } from '@/data/sales';
import { useT } from '@/i18n';
import { usePlain } from '@/theme/plain';

type AlertCardProps = { alert: CameraAlert; acking: boolean; onAck: () => void; onOpen: () => void };

/** Tier 3: one camera alert — level, time, what happened; «Koʻrdim» once, then who saw it; its page (GIF) if it has a clip. */
export function AlertCard({ alert, acking, onAck, onOpen }: AlertCardProps) {
  const { t } = useT();
  const plain = usePlain();
  const acked = alert.acked_at !== null;
  // Plain mode: the table and one sentence of the app's own; never the camera's code, its times or its text.
  const told = plain && alert.kind === 'table_unattended' ? alert.table : null;
  return (
    <Card>
      <Row gap="sm">
        <Badge label={clock(alert.at)} tone={levelTone(alert.level)} />
        {alert.camera && !plain ? (
          <Text variant="caption" tone="muted">
            {[alert.zone, alert.camera].filter(Boolean).join(' · ')}
          </Text>
        ) : null}
      </Row>
      <Text variant="headline" tone={acked ? 'muted' : 'default'}>
        {told ?? alert.title}
      </Text>
      {told ? <Text variant="body">{t('signal.noWaiter')}</Text> : alert.text && !plain ? <Text variant="body">{alert.text}</Text> : null}
      {acked ? (
        <Text variant="footnote" tone="success">
          {t('control.acked', { name: alert.acked_by ?? '', time: alert.acked_at ? clock(alert.acked_at) : '' })}
        </Text>
      ) : null}
      <Row gap="sm" wrap={plain}>
        {alert.clip_url ? <Button title={t('control.clip')} icon="play" size="sm" variant="secondary" onPress={onOpen} /> : null}
        {acked ? null : <Button title={t('control.ack')} icon="check" size="sm" loading={acking} onPress={onAck} />}
      </Row>
    </Card>
  );
}

function Score({ label, value }: { label: string; value: number | null }) {
  return (
    <Box flex align="center" gap="xxs">
      <Text variant="title" tabular>
        {value === null ? '—' : value.toFixed(1)}
      </Text>
      <Text variant="caption" tone="muted" align="center">
        {label}
      </Text>
    </Box>
  );
}

/** Tier 3: guest ratings of the day — the four averages, per waiter, and the latest comments. */
export function RatingCard({ summary }: { summary: RatingsSummary }) {
  const { t } = useT();
  return (
    <Card>
      <Row gap="sm">
        <Score label={t('control.food')} value={summary.avg.food} />
        <Score label={t('control.interior')} value={summary.avg.interior} />
        <Score label={t('control.overall')} value={summary.avg.overall} />
        <Score label={t('control.waiter')} value={summary.avg.waiter} />
      </Row>
      {summary.by_waiter.map((w) => (
        <Text key={w.waiter_id ?? 'none'} variant="body">
          {t('control.byWaiter', { name: w.waiter_name ?? t('control.noWaiter'), avg: w.avg_waiter?.toFixed(1) ?? '—', count: w.count })}
        </Text>
      ))}
      {summary.latest
        .filter((r) => r.comment.trim() !== '')
        .map((r) => (
          <Text key={r.id} variant="footnote" tone="muted">
            {t('control.ratingLine', { time: clock(r.at), table: r.table_name, score: r.overall, comment: r.comment })}
          </Text>
        ))}
    </Card>
  );
}

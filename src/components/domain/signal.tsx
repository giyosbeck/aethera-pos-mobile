import { Badge } from '@/components/atoms/badge';
import { Card } from '@/components/molecules/basics';
import { Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import type { CameraAlert } from '@/data/contract';
import { levelTone } from '@/data/control';
import { clock } from '@/data/sales';
import { detailOf, mss, useNow, type ClipManifest } from '@/data/signal';
import { useT } from '@/i18n';

/**
 * Tier 3: where the table stands. Still waiting → «Mehmon kutmoqda» and a running m:ss from the moment they sat down
 * (the camera's own time); closed → who/what closed it in the camera's words («ofitsiant keldi (6:48)»).
 */
export function WaitStatus({ manifest }: { manifest: ClipManifest }) {
  const { t } = useT();
  const seated = manifest.seated_at ? Date.parse(manifest.seated_at) : Number.NaN;
  const open = manifest.status === 'open' && Number.isFinite(seated);
  const now = useNow(open);
  if (open) {
    return (
      <Card accessibilityLabel={t('signal.waiting')}>
        <Text variant="section" tone="muted">
          {t('signal.waiting')}
        </Text>
        <Text variant="hero" tone="danger" tabular>
          {mss(now - seated)}
        </Text>
      </Card>
    );
  }
  const served = manifest.closed_kind === 'served';
  return (
    <Card>
      <Text variant="section" tone="muted">
        {t(served ? 'signal.served' : 'signal.closed')}
      </Text>
      <Text variant="headline" tone={served ? 'success' : 'default'}>
        {manifest.closed_reason ?? '—'}
      </Text>
      {manifest.dalil ? (
        <Text variant="footnote" tone="muted">
          {t('signal.dalil', { what: t(`signal.dalil.${manifest.dalil}`) })}
        </Text>
      ) : null}
    </Card>
  );
}

/** Tier 3: another signal of the same table that day — time and the camera's words; tap opens it. */
export function SignalRow({ alert, onPress }: { alert: CameraAlert; onPress: () => void }) {
  return (
    <Card onPress={onPress} accessibilityLabel={`${clock(alert.at)} ${alert.title}`}>
      <Row gap="sm">
        <Badge label={clock(alert.at)} tone={levelTone(alert.level)} />
        <Text variant="subhead" shrink>
          {detailOf(alert.text) || alert.title}
        </Text>
      </Row>
    </Card>
  );
}

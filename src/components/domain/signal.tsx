import { Badge } from '@/components/atoms/badge';
import { Card } from '@/components/molecules/basics';
import { Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import type { CameraAlert } from '@/data/contract';
import { levelTone } from '@/data/control';
import { clock } from '@/data/sales';
import { detailOf, mss, useNow, type ClipManifest } from '@/data/signal';
import { minutesOf } from '@/data/waiter-signal';
import { useT } from '@/i18n';
import { usePlain } from '@/theme/plain';

/**
 * Tier 3: where the table stands. Still waiting → «Mehmon kutmoqda» and a running m:ss from the moment they sat down
 * (the camera's own time); closed → who/what closed it in the camera's words («ofitsiant keldi (6:48)»).
 */
export function WaitStatus({ manifest }: { manifest: ClipManifest }) {
  const { t } = useT();
  const plain = usePlain();
  const seated = manifest.seated_at ? Date.parse(manifest.seated_at) : Number.NaN;
  const open = manifest.status === 'open' && Number.isFinite(seated);
  const now = useNow(open);
  if (plain) return <PlainWait manifest={manifest} waited={open ? now - seated : null} />;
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

/** How long the last GIF says they waited, «(6:48)» left out of the camera's own reason: plain mode counts minutes. */
const waitedMinutes = (manifest: ClipManifest) => minutesOf(Math.max(0, ...manifest.gifs.map((gif) => gif.wait_s)) * 1000);
const reasonOf = (manifest: ClipManifest) => (manifest.closed_reason ?? '').replace(/\s*\([\d:]+\)\s*$/, '');

/** Plain mode: how long in whole minutes and what to do; once over, that it is over and how long it took. */
function PlainWait({ manifest, waited }: { manifest: ClipManifest; waited: number | null }) {
  const { t } = useT();
  if (waited !== null) {
    return (
      <Card>
        <Text variant="headline">{t('signal.waiting')}</Text>
        <Text variant="hero" tone="danger">
          {t('signal.minutes', { n: minutesOf(waited) })}
        </Text>
        <Text variant="body">{t('signal.sendWaiter')}</Text>
      </Card>
    );
  }
  const served = manifest.closed_kind === 'served';
  const minutes = waitedMinutes(manifest);
  return (
    <Card>
      <Text variant="headline" tone={served ? 'success' : 'default'}>
        {served ? t('signal.served') : reasonOf(manifest) || t('signal.closed')}
      </Text>
      {minutes > 0 ? <Text variant="body">{t('signal.waited', { n: minutes })}</Text> : null}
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

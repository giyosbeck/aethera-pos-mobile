import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Linking } from 'react-native';

import { Button } from '@/components/atoms/button';
import { Chip } from '@/components/atoms/controls';
import { SignalRow, WaitStatus } from '@/components/domain/signal';
import { WaiterSignal } from '@/components/domain/waiter-signal';
import { Banner } from '@/components/molecules/banner';
import { Card, ChipRow, EmptyState, SectionTitle } from '@/components/molecules/basics';
import { ClipFrame } from '@/components/molecules/clip';
import { Box } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import { createApi, keys } from '@/data/api';
import { shortDay } from '@/data/bron';
import { UNATTENDED_FRESH_MS } from '@/data/changes';
import type { CameraAlert } from '@/data/contract';
import { canControl, localDay } from '@/data/control';
import { isRemote } from '@/data/endpoint';
import { restaurantTransport } from '@/data/remote';
import { fetchRemoteClip, remoteGifSource } from '@/data/remote-clip';
import { clock } from '@/data/sales';
import { useSession } from '@/data/session';
import { homeKeys } from '@/data/use-cloud';
import { captionOf, chipOf, detailOf, fetchManifest, gifUrl, isCloudClip, manifestUrl, mss, sameTable, seriesOf, videoOf } from '@/data/signal';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';
import { usePlain } from '@/theme/plain';

/** `rid`: opened from a home's restaurant screen (no restaurant open): that restaurant through the cloud. */
type Params = { id?: string; day?: string; table?: string; at?: string; kind?: string; rid?: string };

/**
 * One camera signal, opened from its notification or from «Nazorat» (owner 2026-12-19: every notification opens a page
 * with the evidence, inside the app — no browser, no link). Manager / director: the camera's GIF (newest minute; every
 * minute's GIF on chips), how long the guests have waited, and the table's other signals that day. A waiter cannot read
 * `/v1/alerts` and gets no GIF (owner: GIFs for managers and directors only): their page is `WaiterSignal`. Plain mode
 * keeps five things for the manager: the table, how long, what to do, the video and «Koʻrdim».
 */
export default function SignalScreen() {
  const params = useLocalSearchParams<Params>();
  const router = useRouter();
  const { saved } = useSession();
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const id = params.id ?? '';
  const relay = params.rid && saved.remote ? params.rid : null;
  if (canControl(saved.staff) || relay) return <ManagerSignal key={id} id={id} day={params.day ?? localDay(0)} relay={relay} onBack={back} />;
  return <WaiterSignal table={params.table ?? ''} at={params.at ?? ''} seated={params.kind === 'table_seated'} onBack={back} />;
}

function ManagerSignal({ id, day, relay, onBack }: { id: string; day: string; relay: string | null; onBack: () => void }) {
  const { t } = useT();
  const plain = usePlain();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { api: sessionApi, saved } = useSession();
  // Remote (pos-cloud): the camera panel is on the restaurant LAN, so the cloud relays the same series by alert id.
  const remote = relay ? saved.remote : isRemote(saved) ? saved.remote : null;
  const rid = relay ?? remote?.restaurantId ?? null;
  const api = useMemo(() => (relay && saved.remote ? createApi(restaurantTransport(saved.remote, relay), {}) : sessionApi), [relay, saved.remote, sessionApi]);
  const alerts = useQuery({ queryKey: relay ? homeKeys.alerts(relay, day) : keys.alerts(day), queryFn: () => api.alerts(day), retry: false });
  const alert = alerts.data?.alerts.find((a) => a.id === id) ?? null;
  const series = seriesOf(alert?.clip_url);
  // Remote alerts carry `clip_url: "cloud"`, never the LAN link; a LAN series link (older kassa) goes through the cloud too.
  const clipped = series !== null || (rid !== null && isCloudClip(alert?.clip_url));
  // While the guests still wait the camera adds a GIF every minute: the list is read again each minute.
  const list = useQuery({
    queryKey: rid ? ['clip', 'remote', rid, id, day] : ['clip', series ? manifestUrl(series) : ''],
    queryFn: () => (remote && rid ? fetchRemoteClip(remote, rid, id, day) : series ? fetchManifest(series) : null),
    enabled: clipped,
    retry: false,
    refetchInterval: (query) => (query.state.data?.status === 'open' ? 60_000 : false),
  });
  const ack = useMutation({
    mutationFn: () => api.ackAlert(id),
    onSettled: () => queryClient.invalidateQueries({ queryKey: relay ? homeKeys.all : ['alerts'] }),
  });
  const [pick, setPick] = useState<string | null>(null);
  const [videoError, setVideoError] = useState(false);
  // mp4 clips (kitchen after hours, storage door): APK 1.0.3 has no in-app video player, so the phone's player opens it.
  const openVideo = (url: string) => {
    setVideoError(false);
    Linking.openURL(url).catch(() => setVideoError(true));
  };
  const [refreshing, setRefreshing] = useState(false);
  // A pull also tries a GIF that failed again (same address: the frame would otherwise keep its «failed»).
  const [reload, setReload] = useState(0);
  const refresh = () => {
    setRefreshing(true);
    setReload((n) => n + 1);
    void Promise.all([alerts.refetch(), list.refetch()]).finally(() => setRefreshing(false));
  };

  const manifest = list.data ?? null;
  const gifs = manifest?.gifs ?? [];
  const shown = gifs.find((g) => g.gif === pick) ?? gifs[gifs.length - 1] ?? null;
  const caption = shown ? captionOf(shown) : null;
  const others = alert && alerts.data ? sameTable(alerts.data.alerts, alert) : [];
  const place = alert?.table ?? alert?.zone ?? '';
  // An mp4 clip is a LAN link with no cloud route (contract): not offered remotely.
  const video = series || remote ? null : videoOf(alert?.clip_url);
  const gif = shown && remote && rid ? remoteGifSource(remote, rid, id, day, shown.gif) : shown && series ? { uri: gifUrl(series, shown.gif) } : null;

  // A kitchen or storage event is about a place: nobody waited there, so no waiting status and no «waiting» in the label.
  const aboutTable = alert?.kind === 'table_unattended';
  // «Ofitsiant kelmadi» in plain mode is told in the app's own words, never the camera's text.
  const told = plain && aboutTable && alert.table ? alert.table : null;
  // Read when the page opens: whether sending someone still helps.
  const [openedAt] = useState(() => Date.now());
  const fresh = alert !== null && alert.acked_at === null && openedAt - Date.parse(alert.at) <= UNATTENDED_FRESH_MS;

  let clipNote: string | null = null;
  if (alert && !clipped && !video) clipNote = t(remote ? 'remote.noClip' : 'signal.noClip');
  else if (list.error) clipNote = remote ? messageOf(list.error, t) : t('signal.clipOffline');
  else if (clipped && list.isSuccess && !shown) clipNote = t('signal.clipNotYet');

  return (
    <Screen
      title={told ?? alert?.title ?? t('signal.title')}
      subtitle={[alert ? clock(alert.at) : '', plain ? (day === localDay(0) ? '' : shortDay(day)) : day].filter(Boolean).join(' · ')}
      onBack={onBack}
      onRefresh={refresh}
      refreshing={refreshing}
    >
      {alerts.error ? <Banner tone="danger" message={messageOf(alerts.error, t)} /> : null}
      {alerts.data && !alert ? <EmptyState icon="control" message={t('signal.notFound')} /> : null}
      {alert ? (
        <Box gap="md">
          {manifest && aboutTable ? <WaitStatus manifest={manifest} /> : null}
          {gif && shown && caption ? (
            <ClipFrame
              key={reload}
              uri={gif.uri}
              headers={'headers' in gif ? gif.headers : undefined}
              retries={remote ? 3 : 0}
              label={aboutTable ? t('signal.clipLabel', { table: place, wait: shown.wait ?? mss(shown.wait_s * 1000) }) : alert.title}
              caption={(plain
                ? [t('signal.fast')]
                : [
                    caption.range ?? '',
                    t('signal.caption', { covered: caption.covered, seconds: caption.seconds, speed: caption.speed }),
                    caption.earlyBy ? t('signal.early', { s: caption.earlyBy }) : '',
                  ]
              )
                .filter(Boolean)
                .join(' · ')}
              failedText={t(remote ? 'remote.clipFailed' : 'signal.clipOffline')}
              loadingText={t('signal.clipLoading')}
            />
          ) : null}
          {clipNote ? <Banner tone="warning" message={clipNote} /> : null}
          {video ? <Button title={t('control.clip')} icon="play" variant="secondary" block onPress={() => openVideo(video)} /> : null}
          {videoError ? <Banner tone="warning" message={t('control.clipHint')} /> : null}
          {/* Plain mode shows the newest GIF only: nothing to pick from. */}
          {gifs.length > 1 && shown && !plain ? (
            <ChipRow>
              {gifs.map((g) => (
                <Chip key={g.gif} label={chipOf(g)} selected={g.gif === shown.gif} onPress={() => setPick(g.gif)} />
              ))}
            </ChipRow>
          ) : null}
          {told && !manifest ? (
            <Card>
              <Text variant="headline">{t('signal.noWaiter')}</Text>
              {fresh ? <Text variant="body">{t('signal.sendWaiter')}</Text> : null}
            </Card>
          ) : null}
          {told ? null : (
            <Card>
              <Text variant="section" tone="muted">
                {t('signal.detail')}
              </Text>
              {/* The time is in the header; the camera's text starts with its own. */}
              <Text variant="body">{detailOf(alert.text) || alert.title}</Text>
              {manifest?.seated_at && !plain ? (
                <Text variant="footnote" tone="muted">
                  {t('signal.seated', { time: clock(manifest.seated_at) })}
                </Text>
              ) : null}
              {alert.acked_at && !plain ? <AckedLine alert={alert} /> : null}
            </Card>
          )}
          {alert.acked_at && plain ? <AckedLine alert={alert} /> : null}
          {ack.error ? <Banner tone="danger" message={messageOf(ack.error, t)} /> : null}
          {alert.acked_at ? null : <Button title={t('control.ack')} icon="check" block loading={ack.isPending} onPress={() => ack.mutate()} />}
          {plain ? null : <SectionTitle title={t('signal.sameTable', { table: place || '—' })} />}
          {plain ? null : others.length === 0 ? (
            <Text variant="footnote" tone="muted">
              {t('signal.noOthers')}
            </Text>
          ) : (
            others.map((a) => <SignalRow key={a.id} alert={a} onPress={() => router.setParams({ id: a.id, day })} />)
          )}
        </Box>
      ) : null}
    </Screen>
  );
}

function AckedLine({ alert }: { alert: CameraAlert }) {
  const { t } = useT();
  return (
    <Text variant="footnote" tone="success">
      {t('control.acked', { name: alert.acked_by ?? '', time: alert.acked_at ? clock(alert.acked_at) : '' })}
    </Text>
  );
}

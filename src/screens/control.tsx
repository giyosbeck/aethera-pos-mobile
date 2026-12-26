import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking } from 'react-native';

import { Button } from '@/components/atoms/button';
import { Chip } from '@/components/atoms/controls';
import { Input } from '@/components/atoms/input';
import { AlertCard, RatingCard } from '@/components/domain/control';
import { DailyReportView } from '@/components/domain/daily-report';
import { NotificationsOff } from '@/components/domain/notifications-off';
import { Banner } from '@/components/molecules/banner';
import { Card, ChipRow, EmptyState, SectionTitle } from '@/components/molecules/basics';
import { Sheet } from '@/components/molecules/sheet';
import { Box, Stack } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import { keys } from '@/data/api';
import type { Call, CameraAlert } from '@/data/contract';
import { canControl, listedAlerts, localDay } from '@/data/control';
import { isApiError } from '@/data/http';
import { clock, parseCount, useSalesSupported } from '@/data/sales';
import { useSession } from '@/data/session';
import { isCloudClip, seriesOf, videoOf } from '@/data/signal';
import { useSupported } from '@/data/support';
import { switchedOn, useFeaturesOff } from '@/data/version';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';
import { usePlain } from '@/theme/plain';
import { BillsTab, OtkazTab } from '@/screens/oversight-tabs';

const is404 = (error: unknown) => isApiError(error) && error.status === 404;
type Tab = 'report' | 'bills' | 'otkaz' | 'camera' | 'ratings';

/**
 * «Nazorat» for the manager and the director. Tables waiting right now on top; then tabs: the day's report (kassa
 * 0.1.6, no tab on older kassas), «Tushum» bill by bill and «Otkaz» (kassa 0.1.15; fetched only while open), camera alerts (acknowledge, open the clip) with the camera's daily text, and guest
 * ratings; and the way to the stock/sales report. Asked when the screen opens or is pulled down — never polled: the
 * report is heavy for the kassa. Telegram is not used for any of it.
 */
export default function ControlScreen() {
  const { t } = useT();
  const plain = usePlain();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { api, saved } = useSession();
  const [offset, setOffset] = useState(0);
  const day = localDay(offset);
  const allowed = canControl(saved.staff);
  const sales = useSalesSupported();
  // Tabs this restaurant switched off (kassa `features_off`) are hidden and not asked for: Sinov has no NFC tags
  // (owner 2026-12-21: no `ratings`), and iiko does its bills and reports (2026-12-25: no `report`, `bills`). Hidden
  // until the kassa has said, so a chip never vanishes under a finger.
  const off = useFeaturesOff();
  const reportOn = switchedOn(off, 'report');
  const billsOn = switchedOn(off, 'bills');
  const ratingsOn = switchedOn(off, 'ratings');
  const oversight = useSupported('oversight', allowed && billsOn) && billsOn;

  const report = useQuery({ queryKey: keys.report(day), queryFn: () => api.dailyReport(day), retry: false, enabled: allowed && reportOn });
  const alerts = useQuery({ queryKey: keys.alerts(day), queryFn: () => api.alerts(day), retry: false, enabled: allowed });
  const ratings = useQuery({ queryKey: keys.ratings(day, day), queryFn: () => api.ratings(day, day), retry: false, enabled: allowed && ratingsOn });
  // Open guest calls (kassa 0.1.5+); the live feed keeps them current. Shown only: the waiter answers and closes them,
  // so the report's answer times stay the waiter's — except a call the kassa sends to the managers (`to_managers`,
  // Sinov NFC: no waiter at the table): the manager sends someone and closes it here.
  const calls = useQuery({ queryKey: keys.calls, queryFn: api.openCalls, retry: false, enabled: allowed });
  const callDone = useMutation({
    mutationFn: (call: Call) => api.callDone(call.id),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.calls }),
  });
  const ack = useMutation({
    mutationFn: (alert: CameraAlert) => api.ackAlert(alert.id),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['alerts'] }),
  });
  // The kassa's `unacked` also counts the daily report; the badge counts the alerts listed under it.
  const listed = alerts.data ? listedAlerts(alerts.data.alerts) : [];
  const unacked = listed.filter((a) => a.acked_at === null).length;
  // An mp4 clip (kitchen after hours, storage door) has no in-app player in APK 1.0.3: it still opens in the phone's
  // player, as before. A GIF series opens the signal page.
  const [clipError, setClipError] = useState(false);
  const openClip = (url: string | null) => {
    setClipError(url === null);
    if (url) Linking.openURL(url).catch(() => setClipError(true));
  };

  const hasReport = reportOn && !is404(report.error);
  const hasRatings = ratingsOn && !is404(ratings.error);
  const [picked, setPicked] = useState<Tab>('report');
  const missing =
    (picked === 'report' && !hasReport) || (picked === 'ratings' && !hasRatings) || ((picked === 'bills' || picked === 'otkaz') && !oversight);
  // Plain mode opens on «Kamera» until the kassa has said what is off: it loads, or says that there is no connection,
  // where the report tab stood empty.
  const tab: Tab = (off === undefined ? plain : missing) ? 'camera' : picked;

  const [refreshing, setRefreshing] = useState(false);
  const refresh = () => {
    setRefreshing(true);
    // Both tabs are marked stale (a void shows up in «Otkaz» too); only the one on screen is asked now.
    void Promise.all([
      reportOn ? report.refetch() : null,
      alerts.refetch(),
      ratingsOn ? ratings.refetch() : null,
      calls.refetch(),
      queryClient.invalidateQueries({ queryKey: keys.bills(day) }),
      queryClient.invalidateQueries({ queryKey: keys.otkaz(day) }),
    ]).finally(() => setRefreshing(false));
  };

  // Late limits (director): minutes after which a delivery or an answer to a call counts as late.
  const [limits, setLimits] = useState<{ delivery: string; call: string } | null>(null);
  const saveLimits = useMutation({
    mutationFn: (body: { delivery_late_min: number; call_late_min: number }) => api.reportSettings(body),
    onSuccess: () => setLimits(null),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['report'] }),
  });
  const deliveryMin = limits ? parseCount(limits.delivery, 1, 120) : null;
  const callMin = limits ? parseCount(limits.call, 1, 120) : null;
  const openLimits = () => {
    if (!report.data) return;
    saveLimits.reset();
    const { delivery_late_min, call_late_min } = report.data.report.thresholds;
    setLimits({ delivery: String(delivery_late_min), call: String(call_late_min) });
  };

  return (
    <Screen
      title={t('control.title')}
      subtitle={plain ? undefined : day}
      onBack={() => router.back()}
      onRefresh={refresh}
      refreshing={refreshing}
      toolbar={
        <Stack gap="xs">
          <ChipRow>
            <Chip label={t('control.today')} selected={offset === 0} onPress={() => setOffset(0)} />
            <Chip label={t('control.yesterday')} selected={offset === -1} onPress={() => setOffset(-1)} />
          </ChipRow>
          {/* «Kamera» also while the kassa has not said what is off: the alerts must be reachable on a bad Wi-Fi. Plain mode
              is on that tab by itself then. */}
          {(off === undefined && !plain) || hasReport || oversight || hasRatings ? (
            <ChipRow>
              {hasReport ? <Chip label={t('control.tabReport')} selected={tab === 'report'} onPress={() => setPicked('report')} /> : null}
              {oversight ? <Chip label={t('control.tabBills')} selected={tab === 'bills'} onPress={() => setPicked('bills')} /> : null}
              {oversight ? <Chip label={t('control.tabOtkaz')} selected={tab === 'otkaz'} onPress={() => setPicked('otkaz')} /> : null}
              <Chip label={t('control.tabCamera')} selected={tab === 'camera'} onPress={() => setPicked('camera')} />
              {hasRatings ? <Chip label={t('control.tabRatings')} selected={tab === 'ratings'} onPress={() => setPicked('ratings')} /> : null}
            </ChipRow>
          ) : null}
        </Stack>
      }
    >
      <NotificationsOff />
      {offset === 0
        ? calls.data?.calls.map((call) => (
            <Banner
              key={call.id}
              tone="warning"
              icon="bell"
              message={t('control.call', {
                table: call.table_name,
                what: t(call.kind === 'bill' ? 'call.bill' : 'call.waiter'),
                waiter: call.to_managers ? t('control.toManagers') : (call.waiter_name ?? t('control.anyWaiter')),
                since: clock(call.at),
              })}
              action={call.to_managers ? { title: t('call.done'), onPress: () => callDone.mutate(call) } : undefined}
            />
          ))
        : null}
      {callDone.error ? <Banner tone="danger" message={messageOf(callDone.error, t)} /> : null}

      {sales ? <Button title={t('control.sales')} icon="sales" variant="secondary" onPress={() => router.push('/sales')} /> : null}

      {tab === 'report' ? (
        <Box gap="sm">
          {report.error ? <Banner tone="danger" message={messageOf(report.error, t)} /> : null}
          {report.data && off ? (
            <DailyReportView report={report.data.report} onThresholds={saved.staff?.role === 'admin' ? openLimits : undefined} off={off} />
          ) : null}
        </Box>
      ) : null}

      {tab === 'bills' ? <BillsTab day={day} /> : null}
      {tab === 'otkaz' ? <OtkazTab day={day} /> : null}

      {tab === 'camera' ? (
        <Box gap="sm">
          <SectionTitle
            title={t('control.alerts')}
            trailing={unacked > 0 ? <Text variant="footnote" tone="danger">{t('control.unacked', { n: unacked })}</Text> : undefined}
          />
          {is404(alerts.error) ? <Banner tone="warning" message={t('control.unsupported')} /> : null}
          {alerts.error && !is404(alerts.error) ? <Banner tone="danger" message={messageOf(alerts.error, t)} /> : null}
          {ack.error ? <Banner tone="danger" message={messageOf(ack.error, t)} /> : null}
          {clipError ? <Banner tone="warning" message={t('control.clipHint')} /> : null}
          {plain && alerts.isPending ? <Text variant="body" tone="muted">{t('common.loading')}</Text> : null}
          {alerts.data && listed.length === 0 ? <EmptyState icon="control" message={t('control.noAlerts')} /> : null}
          {listed.map((alert) => (
            <AlertCard
              key={alert.id}
              alert={alert}
              acking={ack.isPending && ack.variables?.id === alert.id}
              onAck={() => ack.mutate(alert)}
              onOpen={() =>
                seriesOf(alert.clip_url) || isCloudClip(alert.clip_url) ? router.push({ pathname: '/signal', params: { id: alert.id, day } }) : openClip(videoOf(alert.clip_url))
              }
            />
          ))}
        </Box>
      ) : null}

      {tab === 'camera' && alerts.data && alerts.data.reports.length > 0 ? (
        <Box gap="sm">
          <SectionTitle title={t('control.reports')} />
          {alerts.data.reports.map((daily) => (
            <Card key={daily.id}>
              <Text variant="headline">{daily.title}</Text>
              <Text variant="body">{daily.text}</Text>
            </Card>
          ))}
        </Box>
      ) : null}

      {tab === 'ratings' ? (
        <Box gap="sm">
          {ratings.error ? <Banner tone="danger" message={messageOf(ratings.error, t)} /> : null}
          {ratings.data && ratings.data.count === 0 ? <EmptyState icon="star" message={t('control.noRatings')} /> : null}
          {ratings.data && ratings.data.count > 0 ? <RatingCard summary={ratings.data} /> : null}
        </Box>
      ) : null}

      <Sheet
        visible={limits !== null}
        title={t(off?.has('calls') ? 'report.thresholdsDelivery' : 'report.thresholds', { delivery: deliveryMin ?? '…', call: callMin ?? '…' })}
        onClose={() => setLimits(null)}
        footer={
          <Button
            title={t('common.save')}
            block
            disabled={deliveryMin === null || callMin === null}
            loading={saveLimits.isPending}
            onPress={() => deliveryMin !== null && callMin !== null && saveLimits.mutate({ delivery_late_min: deliveryMin, call_late_min: callMin })}
          />
        }
      >
        {saveLimits.error ? <Banner tone="danger" message={messageOf(saveLimits.error, t)} /> : null}
        <Text variant="section" tone="muted">
          {t('report.deliveryMin')}
        </Text>
        <Input
          large
          accessibilityLabel={t('report.deliveryMin')}
          keyboardType="number-pad"
          value={limits?.delivery ?? ''}
          onChangeText={(delivery) => limits && setLimits({ ...limits, delivery })}
          invalid={limits !== null && deliveryMin === null}
        />
        {off?.has('calls') ? null : (
          <>
            <Text variant="section" tone="muted">
              {t('report.callMin')}
            </Text>
            <Input
              large
              accessibilityLabel={t('report.callMin')}
              keyboardType="number-pad"
              value={limits?.call ?? ''}
              onChangeText={(call) => limits && setLimits({ ...limits, call })}
              invalid={limits !== null && callMin === null}
            />
          </>
        )}
      </Sheet>
    </Screen>
  );
}

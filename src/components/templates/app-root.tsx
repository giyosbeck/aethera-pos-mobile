import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, type ReactNode } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { PinReminder } from '@/components/domain/pin-change';
import { EndedCarts } from '@/components/templates/ended-carts';
import { PlainMode } from '@/components/templates/plain-mode';
import { SignalTaps } from '@/components/templates/signal-taps';
import { UpdateGate } from '@/components/templates/update-gate';
import { useCameraAlarms, useManagerCalls, useWaiterSeated, useWaiterUnattended } from '@/data/alerts';
import { ApkUpdateProvider } from '@/data/apk-update';
import { canControl } from '@/data/control';
import { isRemote, scopeOf } from '@/data/endpoint';
import { useKeepalive, wantsKeepalive } from '@/data/keepalive';
import { usePush } from '@/data/push';
import { routeFor, allowedSegments } from '@/data/route';
import { LiveProvider, useLive } from '@/data/live';
import { SessionProvider, useSession } from '@/data/session';
import { useBackgroundUpdates } from '@/data/updates';
import { I18nProvider, useT } from '@/i18n';
import { useTheme } from '@/theme';
import { PlainProvider, usePlain } from '@/theme/plain';

/**
 * Contract: the waiter app polls every 2 s, the kitchen screen every 1 s. Through pos-cloud (remote) every 4 s: its
 * contract asks 3–5 s and limits 240 calls a minute per session and per IP, refetches and photos included.
 */
const POLL_MS = { waiter: 2000, kitchen: 1000, remote: 4000 } as const;

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 1000, refetchOnWindowFocus: false } },
});

/** Every failed query/mutation goes through the session's 401 handling (re-pair or re-enter PIN). */
function Queries({ children }: { children: ReactNode }) {
  const { handleAuthError, saved } = useSession();
  // Unpairing (another kassa, or leaving the demo) drops everything cached: a list the next kassa answers 404 for
  // would otherwise keep the old one (demo people under «Telegram kod bilan kirish», a demo call banner).
  const device = scopeOf(saved);
  const paired = useRef(device);
  useEffect(() => {
    if (paired.current === device) return;
    paired.current = device;
    void queryClient.resetQueries();
  }, [device]);
  useEffect(() => {
    const onQuery = queryClient.getQueryCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'error') handleAuthError(event.action.error);
    });
    const onMutation = queryClient.getMutationCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'error') handleAuthError(event.action.error);
    });
    return () => {
      onQuery();
      onMutation();
    };
  }, [handleAuthError]);
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

/**
 * Sends the device to the one screen its session allows (connect → PIN → mode → waiter/kitchen). The screens pushed over
 * the old home go first: «Chiqish (PIN)» or «Bosh sahifa» from Sozlamalar would otherwise leave that home mounted under
 * the new one, its alert hooks too, and every alert rang twice after the next sign-in (found 2026-12-20).
 */
function Guard() {
  const { loaded, saved } = useSession();
  const segments = useSegments();
  const router = useRouter();
  const target = routeFor(saved);
  const here = segments[0] ?? '';
  const cloud = saved.remote !== null;
  useEffect(() => {
    if (!loaded) return;
    if (allowedSegments(target, cloud).includes(here)) return;
    if (router.canDismiss()) router.dismissAll();
    router.replace(`/${target}`);
  }, [loaded, target, here, router, cloud]);
  return null;
}

function Live({ children }: { children: ReactNode }) {
  const { saved } = useSession();
  return (
    <LiveProvider intervalMs={POLL_MS[isRemote(saved) ? 'remote' : saved.mode === 'kitchen' ? 'kitchen' : 'waiter']}>
      <PlainMode />
      <StaffRefresh />
      <CameraAlarms />
      <SignalTaps />
      <PinReminder />
      <EndedCarts />
      <Keepalive />
      <Push />
      {children}
    </LiveProvider>
  );
}

/** APK 1.0.4: the feed keeps ringing with the phone in a pocket (no-op on older APKs). */
function Keepalive() {
  const { saved } = useSession();
  const { online } = useLive();
  const { t } = useT();
  useKeepalive(wantsKeepalive(saved), online, { title: t('keepalive.title'), body: t('keepalive.body'), stopped: t('keepalive.stopped') });
  return null;
}

/** The same people ring with the app closed, where the app has push (`hasPush`). A restricted session registers later. */
function Push() {
  const { api, saved } = useSession();
  const { locale } = useT();
  usePush(wantsKeepalive(saved) && saved.staff?.must_change_pin !== true, api, saved.staffToken, locale);
  return null;
}

/**
 * Who is signed in, read again from the kassa once per session and app start: the super admin / biznes egasi gets his
 * `cloud_role` from the cloud sync, possibly after this phone signed in (owner 2026-12-20 saw «Direktor»). An older
 * kassa without `/v1/session` (404) changes nothing.
 */
function StaffRefresh() {
  const { api, saved, refreshStaff } = useSession();
  const me = useQuery({
    queryKey: ['session', saved.staffToken],
    queryFn: api.session,
    enabled: saved.staffToken !== null && saved.staff !== null && !saved.demo,
    retry: false,
    staleTime: Infinity,
  });
  useEffect(() => {
    if (me.data?.staff) void refreshStaff(me.data.staff);
  }, [me.data, refreshStaff]);
  return null;
}

/**
 * Manager and director: a heads-up for camera warn/alarm alerts in any mode (the full list is in «Nazorat»). Waiters:
 * «ofitsiant kelmadi» where the kassa sends it to them (`camera_alerts_to_waiters`).
 */
function CameraAlarms() {
  const { saved } = useSession();
  const { t } = useT();
  const plain = usePlain();
  useCameraAlarms(canControl(saved.staff), t('control.alarm'), plain ? t('control.alarm') : undefined);
  useWaiterUnattended(saved.staff?.role === 'waiter', (table) => ({
    title: t('control.unattendedTitle', { table }),
    body: t('control.unattendedBody'),
  }));
  useWaiterSeated(saved.staff?.role === 'waiter', (table) => ({ title: t('control.seatedTitle', { table }), body: t('control.seatedBody') }));
  useManagerCalls(canControl(saved.staff), (call) => ({ title: t('call.title', { table: call.table_name }), body: t('call.toManagers') }));
  return null;
}

/** The app shell: providers, the session guard and the route stack. */
export function AppRoot() {
  const { colors, scheme } = useTheme();
  useBackgroundUpdates();
  return (
    <GestureHandlerRootView className="flex-1">
      <SafeAreaProvider>
        <PlainProvider>
        <I18nProvider>
          <ApkUpdateProvider>
          <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
          <UpdateGate>
          <SessionProvider>
            <Queries>
              <Live>
                <Guard />
                <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }} />
              </Live>
            </Queries>
          </SessionProvider>
          </UpdateGate>
          </ApkUpdateProvider>
        </I18nProvider>
        </PlainProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

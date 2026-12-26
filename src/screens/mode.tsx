import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';

import { Button } from '@/components/atoms/button';
import type { IconName } from '@/components/atoms/icon';
import { NotificationsOff } from '@/components/domain/notifications-off';
import { HubTile } from '@/components/molecules/basics';
import { Screen } from '@/components/templates/screen';
import { useSeatedAlerts } from '@/data/alerts';
import { keys } from '@/data/api';
import { canBatch, useBatchesSupported } from '@/data/batches';
import { canControl } from '@/data/control';
import { isRemote } from '@/data/endpoint';
import { canPurchase, hubTiles, plainTiles, purchasesTile, type HubTile as Tile } from '@/data/hub';
import { hasStopList } from '@/data/menu';
import { usePurchasesSupport } from '@/data/purchases';
import { useSession } from '@/data/session';
import { canStop } from '@/data/session-store';
import { useSupported } from '@/data/support';
import { useFeaturesOff } from '@/data/version';
import { roleLabel, useT, type Key } from '@/i18n';
import { usePlain } from '@/theme/plain';

const TILES: Record<Tile, { icon: IconName; title: Key; note: Key }> = {
  purchases: { icon: 'cart', title: 'hub.purchases', note: 'hub.purchasesNote' },
  batches: { icon: 'batch', title: 'batch.title', note: 'hub.batchesNote' },
  stopList: { icon: 'block', title: 'stop.title', note: 'hub.stopNote' },
  staff: { icon: 'people', title: 'staff.title', note: 'hub.staffNote' },
  control: { icon: 'control', title: 'control.title', note: 'hub.controlNote' },
  waiter: { icon: 'table', title: 'mode.waiter', note: 'hub.waiterNote' },
  kitchen: { icon: 'kitchen', title: 'mode.kitchen', note: 'hub.kitchenNote' },
};

/**
 * Home of the manager, the director and the cashier (no fixed screen): their work as tiles, and the two device modes
 * (take orders like a waiter, or show the kitchen queue). Settings → «Bosh sahifa» comes back here.
 */
export default function ModeScreen() {
  const { t } = useT();
  const router = useRouter();
  const { api, saved, setMode, logout, goHome } = useSession();
  const staff = saved.staff;
  // A manager / cashier who booked a bron hears it here too (once: the waiter home shares the same «told» list).
  useSeatedAlerts(staff?.id, (seated) => ({ title: t('bron.seatedTitle', { table: seated.table_name }), body: seated.message }));
  const menu = useQuery({ queryKey: keys.menu, queryFn: api.menu, staleTime: 60_000, enabled: canStop(staff) });
  const batches = useBatchesSupported(canBatch(staff));
  const people = useSupported('staff', canControl(staff));
  const control = useSupported('alerts', canControl(staff));
  const off = useFeaturesOff();
  const plain = usePlain();
  const shown = hubTiles(staff, { batches, staff: people, control, stopList: menu.data ? hasStopList(menu.data) : false }, off);
  const tiles = plain ? plainTiles(shown) : shown;
  const purchases = purchasesTile(usePurchasesSupport(canPurchase(staff)));
  // Remote (pos-cloud): which restaurant is open and as whom; switching restaurants lives here.
  const remote = isRemote(saved) ? saved.remote : null;

  // Zakupka needs kassa 0.1.11 (`/v1/purchases`): on an older one its tile only says so.
  const open: Record<Tile, (() => void) | undefined> = {
    purchases: purchases.opens ? () => router.push('/purchases') : undefined,
    batches: () => router.push('/batches'),
    stopList: () => router.push('/stop-list'),
    staff: () => router.push('/staff'),
    control: () => router.push('/control'),
    waiter: () => void setMode('waiter'),
    kitchen: () => void setMode('kitchen'),
  };

  return (
    <Screen
      title={t('mode.title')}
      subtitle={remote ? `${saved.restaurant ?? ''} · ${roleLabel(t, remote.user.role)}` : staff?.name}
    >
      <NotificationsOff />
      {tiles.map((tile) => (
        <HubTile
          key={tile}
          icon={TILES[tile].icon}
          title={t(TILES[tile].title)}
          note={t(tile === 'purchases' ? purchases.note : TILES[tile].note)}
          onPress={open[tile]}
        />
      ))}
      {/* Super admin / biznes egasi: back to their own home (businesses, restaurants), remotely or on the Wi-Fi. */}
      {remote || staff?.cloud_role ? <Button title={t('home.back')} icon="dish" variant="secondary" onPress={() => void goHome()} /> : null}
      <Button title={t('settings.title')} icon="settings" variant="secondary" onPress={() => router.push('/settings')} />
      <Button title={t(remote ? 'remote.logout' : 'settings.logout')} icon="logout" variant="ghost" onPress={logout} />
    </Screen>
  );
}

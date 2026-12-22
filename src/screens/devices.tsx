import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';

import { Button } from '@/components/atoms/button';
import { DeviceCard } from '@/components/domain/oversight';
import { Banner } from '@/components/molecules/banner';
import { EmptyState } from '@/components/molecules/basics';
import { Sheet } from '@/components/molecules/sheet';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import { keys } from '@/data/api';
import type { ListedDevice } from '@/data/contract';
import { canControl } from '@/data/control';
import { flatPages } from '@/data/oversight';
import { useSession } from '@/data/session';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';

/**
 * «Qurilmalar» (kassa 0.1.15, manager and director): every paired phone, tablet, kitchen screen and guest tablet, who
 * last signed in on it, and «Uzish» — its token and sessions stop at once, it needs a new 6-digit code (a lost phone).
 * The phone in hand has no «Uzish» (the kassa says 409 `own_device`: «Chiqish» is the way out).
 */
export default function DevicesScreen() {
  const { t } = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { api, saved } = useSession();
  const pages = useInfiniteQuery({
    queryKey: keys.devices,
    queryFn: ({ pageParam }) => api.devices(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
    retry: false,
    enabled: canControl(saved.staff),
  });
  const devices = flatPages(pages.data?.pages, (page) => page.devices);
  const [asking, setAsking] = useState<ListedDevice | null>(null);
  const revoke = useMutation({
    mutationFn: (device: ListedDevice) => api.revokeDevice(device.id),
    // Only the sheet this request belongs to closes (another device may have been opened meanwhile).
    onSuccess: (_, device) => setAsking((open) => (open?.id === device.id ? null : open)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.devices }),
  });
  const ask = (device: ListedDevice) => {
    revoke.reset();
    setAsking(device);
  };
  const [refreshing, setRefreshing] = useState(false);
  const refresh = () => {
    setRefreshing(true);
    void pages.refetch().finally(() => setRefreshing(false));
  };

  return (
    <Screen title={t('devices.title')} subtitle={saved.staff?.name} onBack={() => router.back()} onRefresh={refresh} refreshing={refreshing}>
      <Text variant="callout" tone="muted">
        {t('devices.hint')}
      </Text>
      {pages.error ? <Banner tone="danger" message={messageOf(pages.error, t)} /> : null}
      {pages.data && devices.length === 0 ? <EmptyState icon="qr" message={t('devices.none')} /> : null}
      {devices.map((device) => (
        <DeviceCard key={device.id} device={device} busy={revoke.isPending && revoke.variables?.id === device.id} onRevoke={() => ask(device)} />
      ))}
      {pages.hasNextPage ? (
        <Button title={t('common.more')} variant="secondary" loading={pages.isFetchingNextPage} onPress={() => void pages.fetchNextPage()} />
      ) : null}
      <Sheet
        visible={asking !== null}
        title={t('devices.revokeTitle', { name: asking?.name ?? '' })}
        onClose={() => setAsking(null)}
        footer={
          <Button
            title={t('devices.revoke')}
            icon="block"
            variant="destructive"
            block
            loading={revoke.isPending}
            onPress={() => asking && revoke.mutate(asking)}
          />
        }
      >
        {revoke.error ? <Banner tone="danger" message={messageOf(revoke.error, t)} /> : null}
        <Text variant="body">{t('devices.revokeText')}</Text>
      </Sheet>
    </Screen>
  );
}

import { Banner } from '@/components/molecules/banner';
import { canControl } from '@/data/control';
import { isRemote } from '@/data/endpoint';
import { turnOnNotifications, useNotificationsRefused } from '@/data/notify-permission';
import { useSession } from '@/data/session';
import { useKassaPushes } from '@/data/version';
import { useT } from '@/i18n';

/**
 * Tier 3: «Bildirishnoma oʻchiq» over the page of a person the kassa pushes to (contract «Push notifications»: waiters,
 * managers, directors; never cooks, cashiers or a cloud session), while this phone refuses notifications.
 */
export function NotificationsOff() {
  const { saved } = useSession();
  const pushes = useKassaPushes();
  const pushed = saved.staff?.role === 'waiter' || canControl(saved.staff);
  if (!pushes || !pushed || saved.demo || saved.menu || isRemote(saved)) return null;
  return <WhileRefused />;
}

/** Apart, so that the permission is read only for those people. */
function WhileRefused() {
  const { t } = useT();
  if (!useNotificationsRefused()) return null;
  return (
    <Banner
      tone="danger"
      icon="bellOff"
      message={t('push.off')}
      stacked
      action={{ title: t('push.turnOn'), onPress: () => void turnOnNotifications().catch(() => undefined) }}
    />
  );
}

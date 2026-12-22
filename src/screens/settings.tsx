import { useRouter } from 'expo-router';
import { useState } from 'react';

import { Button } from '@/components/atoms/button';
import { Chip } from '@/components/atoms/controls';
import { PinChangeSheet } from '@/components/domain/pin-change';
import { Card } from '@/components/molecules/basics';
import { Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import { canBatch, useBatchesSupported } from '@/data/batches';
import { baseUrlOf } from '@/data/connect-link';
import { canControl } from '@/data/control';
import { isRemote, remoteHost } from '@/data/endpoint';
import { pinChangeSupported } from '@/data/pin-change';
import { canSell, useSalesSupported } from '@/data/sales';
import { useSupported } from '@/data/support';
import { useSession } from '@/data/session';
import { canStop, modeForRole } from '@/data/session-store';
import { useUpdateInfo } from '@/data/updates';
import { personRole, roleLabel, useT } from '@/i18n';

function Line({ label, value }: { label: string; value: string }) {
  return (
    <Row justify="space-between">
      <Text variant="callout" tone="muted">
        {label}
      </Text>
      <Text variant="callout" shrink numberOfLines={1}>
        {value}
      </Text>
    </Row>
  );
}

/** Language, who is signed in, which kassa, which OTA update is running; sign out / unpair. */
export default function SettingsScreen() {
  const { t, locale, setLocale } = useT();
  const router = useRouter();
  const { saved, logout, forgetServer, setMode } = useSession();
  const update = useUpdateInfo();
  // Roles without a fixed screen (director, manager, cashier, any role newer than this app) switch waiter ⇄ kitchen.
  // Back to the home hub from a mode the person picked there (on the hub itself there is nothing to go back to).
  const canSwitch = saved.staff !== null && modeForRole(saved.staff.role) === null && saved.mode !== null;
  const sales = useSalesSupported() && canSell(saved.staff);
  const batches = useBatchesSupported(canBatch(saved.staff));
  // «Nazorat» and «Xodimlar» only when this kassa has them (0.1.5+); on 0.1.2 they would only say «update the kassa».
  const control = useSupported('alerts', canControl(saved.staff));
  const staffSupported = useSupported('staff', canControl(saved.staff));
  // «Qurilmalar» (kassa 0.1.15): a lost phone is cut off from here.
  const devices = useSupported('oversight', canControl(saved.staff));
  // Remote (pos-cloud): the cloud role, the cloud host; no devices, PIN change or «Kassadan uzish» (contract: not relayed).
  const remote = isRemote(saved) ? saved.remote : null;
  const role = remote ? roleLabel(t, remote.user.role) : saved.staff ? personRole(t, saved.staff) : '';
  const server = saved.demo
    ? t('common.demo')
    : remote
      ? t('remote.server', { host: remoteHost() })
      : saved.server
        ? baseUrlOf(saved.server)
        : '—';
  // Own PIN (Sinov 2026-12-20): only where the kassa has it (it sends `pin_initial`); Namuna's kassa does not.
  const [pinOpen, setPinOpen] = useState(false);
  return (
    <Screen title={t('settings.title')} onBack={() => router.back()}>
      <Card>
        <Text variant="section" tone="muted">
          {t('settings.language')}
        </Text>
        <Row gap="sm">
          <Chip label="Oʻzbekcha" selected={locale === 'uz'} onPress={() => setLocale('uz')} />
          <Chip label="Русский" selected={locale === 'ru'} onPress={() => setLocale('ru')} />
        </Row>
      </Card>
      <Card>
        <Line label={t('settings.staff')} value={`${saved.staff?.name ?? '—'} · ${role}`} />
        <Line label={t('settings.server')} value={remote ? `${saved.restaurant ?? ''} · ${server}` : server} />
        <Line label={t('settings.version')} value={`${update.runtime} · ${update.channel || 'dev'} · ${update.label}`} />
      </Card>
      {update.pending ? (
        <Card>
          <Text variant="headline">{t('settings.updatePending')}</Text>
          <Button title={t('settings.applyUpdate')} onPress={update.apply} />
        </Card>
      ) : null}
      {canSwitch ? (
        <Button
          title={t('settings.switchMode')}
          variant="secondary"
          onPress={() => {
            // Leave Settings too: it is allowed on the hub as well, so the guard alone would keep the person here.
            void setMode(null);
            if (router.canDismiss()) router.dismissAll();
          }}
        />
      ) : null}
      {canStop(saved.staff) ? (
        <Button title={t('stop.title')} icon="block" variant="secondary" onPress={() => router.push('/stop-list')} />
      ) : null}
      {control ? (
        <Button title={t('control.title')} icon="control" variant="secondary" onPress={() => router.push('/control')} />
      ) : null}
      {staffSupported ? (
        <Button title={t('staff.title')} icon="people" variant="secondary" onPress={() => router.push('/staff')} />
      ) : null}
      {remote ? (
        <Button title={t('restaurants.switch')} icon="dish" variant="secondary" onPress={() => router.push('/restaurants')} />
      ) : null}
      {remote?.user.role === 'superadmin' ? (
        <Button title={t('owners.title')} icon="people" variant="secondary" onPress={() => router.push('/owners')} />
      ) : null}
      {devices && !remote ? <Button title={t('devices.title')} icon="qr" variant="secondary" onPress={() => router.push('/devices')} /> : null}
      {sales ? <Button title={t('sales.title')} icon="sales" variant="secondary" onPress={() => router.push('/sales')} /> : null}
      {batches ? <Button title={t('batch.title')} icon="batch" variant="secondary" onPress={() => router.push('/batches')} /> : null}
      {pinChangeSupported(saved.staff) && !remote ? (
        <Button title={t('pin.change')} icon="person" variant="secondary" onPress={() => setPinOpen(true)} />
      ) : null}
      <Button title={t('settings.licenses')} variant="secondary" onPress={() => router.push('/licenses')} />
      {remote ? (
        <>
          <Text variant="footnote" tone="muted">
            {t('remote.hidden')}
          </Text>
          <Button title={t('remote.logout')} icon="logout" variant="secondary" onPress={logout} />
        </>
      ) : (
        <>
          <Button title={t('settings.logout')} icon="logout" variant="secondary" onPress={logout} />
          <Button title={t('settings.forget')} variant="destructive" onPress={forgetServer} />
        </>
      )}
      <PinChangeSheet visible={pinOpen} onClose={() => setPinOpen(false)} />
    </Screen>
  );
}

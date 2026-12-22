import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { useState } from 'react';

import { Button } from '@/components/atoms/button';
import { Chip } from '@/components/atoms/controls';
import { Input } from '@/components/atoms/input';
import { Banner } from '@/components/molecules/banner';
import { ChipRow } from '@/components/molecules/basics';
import { Sheet } from '@/components/molecules/sheet';
import { Text } from '@/components/primitives/text';
import { createApi } from '@/data/api';
import type { HomeRestaurant } from '@/data/cloud-home';
import { restaurantTransport } from '@/data/remote';
import { firstPin, pinFromBytes, staffBody, staffPhoneOk, type StaffDraft } from '@/data/staff';
import { homeKeys, useCloud } from '@/data/use-cloud';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';

const NEW_PIN = /^\d{6,8}$/;

/**
 * «PIN kod» (super admin, biznes egasi): one PIN for every restaurant, changed in the cloud and passed to each kassa by
 * its agent. This phone stays signed in; the person's other sessions end (pos-cloud [15:32]).
 */
export function MyPinSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useT();
  const cloud = useCloud();
  const [form, setForm] = useState({ old: '', next: '', again: '' });
  const [done, setDone] = useState(false);
  const save = useMutation({
    mutationFn: () => (cloud ? cloud.home.changeMyPin(form.old, form.next) : Promise.reject(new Error('not remote'))),
    onSuccess: () => {
      setForm({ old: '', next: '', again: '' });
      setDone(true);
    },
  });
  const close = () => {
    setForm({ old: '', next: '', again: '' });
    setDone(false);
    save.reset();
    onClose();
  };
  const mismatch = form.again !== '' && form.again !== form.next;
  const ok = form.old.length >= 4 && NEW_PIN.test(form.next) && form.next === form.again;
  const digits = (value: string) => value.replace(/\D/g, '');
  return (
    <Sheet
      visible={visible}
      title={t('home.pin')}
      onClose={close}
      footer={done ? undefined : <Button title={t('staff.save')} block disabled={!ok} loading={save.isPending} onPress={() => save.mutate()} />}
    >
      {done ? <Banner tone="success" icon="check" message={t('mypin.done')} /> : null}
      {save.error ? <Banner tone="danger" message={messageOf(save.error, t)} /> : null}
      {done ? null : (
        <>
          <Text variant="footnote" tone="muted">
            {t('home.pinNote')}
          </Text>
          <Input
            accessibilityLabel={t('mypin.old')}
            placeholder={t('mypin.old')}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={8}
            value={form.old}
            onChangeText={(old) => setForm({ ...form, old: digits(old) })}
          />
          <Input
            accessibilityLabel={t('mypin.new')}
            placeholder={t('mypin.new')}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={8}
            value={form.next}
            onChangeText={(next) => setForm({ ...form, next: digits(next) })}
          />
          <Input
            accessibilityLabel={t('mypin.again')}
            placeholder={t('mypin.again')}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={8}
            invalid={mismatch}
            value={form.again}
            onChangeText={(again) => setForm({ ...form, again: digits(again) })}
          />
          {mismatch ? (
            <Text variant="callout" tone="danger">
              {t('mypin.mismatch')}
            </Text>
          ) : null}
        </>
      )}
    </Sheet>
  );
}

export type LeaderRole = 'admin' | 'manager';

/**
 * «+ Direktor / + Menejer» on a business (owner 2026-12-20, the registration chain): added on the chosen restaurant's
 * kassa through the cloud relay (`POST /v1/staff`), as Xodimlar does — the cloud creates owners only. A random first
 * PIN, shown here once (the kassa marks it given and asks them to change it); the kassa mirror lists them in about a
 * minute. Only online restaurants can be chosen.
 */
export function LeaderSheet({ role, restaurants, onClose }: { role: LeaderRole | null; restaurants: HomeRestaurant[]; onClose: () => void }) {
  const { t } = useT();
  const queryClient = useQueryClient();
  const cloud = useCloud();
  const online = restaurants.filter((r) => r.online);
  const [form, setForm] = useState<{ name: string; phone: string; restaurant: string | null }>({ name: '', phone: '', restaurant: null });
  const [given, setGiven] = useState<string | null>(null);
  const picked = form.restaurant ?? (online.length === 1 ? (online[0]?.id ?? null) : null);
  const save = useMutation({
    mutationFn: async () => {
      if (!cloud || !role || !picked) throw new Error('not ready');
      const draft: StaffDraft = { id: null, name: form.name, role, station: null, pin: '', active: true, phone: form.phone };
      const first = firstPin(draft, () => pinFromBytes(Crypto.getRandomBytes(4)));
      if (!first) throw new Error('no first PIN');
      await createApi(restaurantTransport(cloud.remote, picked), {}).addStaff(staffBody({ ...draft, pin: first.pin }));
      return { name: form.name.trim(), pin: first.pin };
    },
    onSuccess: (made) => {
      setForm({ name: '', phone: '', restaurant: null });
      setGiven(t('leader.done', made));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: homeKeys.all }),
  });
  const close = () => {
    setForm({ name: '', phone: '', restaurant: null });
    setGiven(null);
    save.reset();
    onClose();
  };
  const ok = form.name.trim().length >= 2 && picked !== null && staffPhoneOk(form.phone);
  return (
    <Sheet
      visible={role !== null}
      title={t(role === 'admin' ? 'business.addDirector' : 'business.addManager')}
      onClose={close}
      footer={given ? undefined : <Button title={t('staff.save')} block disabled={!ok} loading={save.isPending} onPress={() => save.mutate()} />}
    >
      {given ? <Banner tone="success" icon="check" message={given} action={{ title: t('staff.givenOk'), onPress: close }} /> : null}
      {save.error ? <Banner tone="danger" message={messageOf(save.error, t)} /> : null}
      {given ? null : (
        <>
          <Input accessibilityLabel={t('staff.name')} placeholder={t('staff.name')} value={form.name} onChangeText={(name) => setForm({ ...form, name })} />
          <Text variant="section" tone="muted">
            {t('leader.restaurant')}
          </Text>
          {online.length === 0 ? <Banner tone="warning" message={t('leader.noOnline')} /> : null}
          <ChipRow>
            {online.map((r) => (
              <Chip key={r.id} label={r.name} selected={picked === r.id} onPress={() => setForm({ ...form, restaurant: r.id })} />
            ))}
          </ChipRow>
          <Input
            accessibilityLabel={t('staff.phone')}
            placeholder={t('staff.phone')}
            keyboardType="phone-pad"
            maxLength={20}
            invalid={!staffPhoneOk(form.phone)}
            value={form.phone}
            onChangeText={(phone) => setForm({ ...form, phone })}
          />
          <Text variant="footnote" tone="muted">
            {t('leader.hint')}
          </Text>
        </>
      )}
    </Sheet>
  );
}

/** «Restoran qoʻshish» (super admin): its agent key comes back once and stays only in this sheet's state. */
export function RestaurantSheet({ businessId, visible, onClose }: { businessId: string; visible: boolean; onClose: () => void }) {
  const { t } = useT();
  const queryClient = useQueryClient();
  const cloud = useCloud();
  const [name, setName] = useState('');
  const [made, setMade] = useState<{ key: string | null } | null>(null);
  const save = useMutation({
    mutationFn: () => (cloud ? cloud.home.addRestaurant(businessId, name) : Promise.reject(new Error('not remote'))),
    onSuccess: (r) => {
      setName('');
      setMade({ key: r.agentToken });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: homeKeys.all }),
  });
  const close = () => {
    setName('');
    setMade(null);
    save.reset();
    onClose();
  };
  return (
    <Sheet
      visible={visible}
      title={t('business.addRestaurant')}
      onClose={close}
      footer={made ? <Button title={t('common.close')} block variant="secondary" onPress={close} /> : <Button title={t('staff.save')} block disabled={name.trim().length < 2} loading={save.isPending} onPress={() => save.mutate()} />}
    >
      {save.error ? <Banner tone="danger" message={messageOf(save.error, t)} /> : null}
      {made ? (
        made.key ? (
          <>
            <Text variant="body" selectable>
              {t('business.agentKey', { key: made.key })}
            </Text>
            <Text variant="footnote" tone="muted">
              {t('business.agentKeyNote')}
            </Text>
          </>
        ) : (
          <Banner tone="warning" message={t('business.agentKeyNone')} />
        )
      ) : (
        <Input accessibilityLabel={t('business.restaurantName')} placeholder={t('business.restaurantName')} value={name} onChangeText={setName} />
      )}
    </Sheet>
  );
}

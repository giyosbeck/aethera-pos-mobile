import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking } from 'react-native';

import { Badge } from '@/components/atoms/badge';
import { Button } from '@/components/atoms/button';
import { Chip, IconButton } from '@/components/atoms/controls';
import { Input } from '@/components/atoms/input';
import { DeletedStaffList, PhoneClashRestore, StaffDeleteButton, StaffRemovalSheet, StaffViewChips } from '@/components/domain/staff-delete';
import { Banner } from '@/components/molecules/banner';
import { Card, ChipRow } from '@/components/molecules/basics';
import { Sheet } from '@/components/molecules/sheet';
import { Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import { keys } from '@/data/api';
import type { Role, StaffRow } from '@/data/contract';
import { isApiError } from '@/data/http';
import { isRemote } from '@/data/endpoint';
import { useSession } from '@/data/session';
import { defaultPin, firstPin, manageableRoles, pinFromBytes, staffBody, staffPhoneOk, type FirstPin, type StaffDraft } from '@/data/staff';
import { useStaffRemoval, visibleStaff } from '@/data/staff-removal';
import { useStations } from '@/data/stations';
import { useRoleLadder } from '@/data/version';
import { personRole, roleLabel, useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';

type Draft = StaffDraft;
const blank = (role: Role): Draft => ({ id: null, name: '', role, station: null, pin: '', active: true, phone: '' });

/**
 * Staff (kassa 0.1.5), same rules as the kassa Admin → Xodimlar: the director adds and edits anyone, the manager only
 * waiters and kitchen staff. A PIN is set here; the person links Telegram once for code login.
 */
export default function StaffScreen() {
  const { t } = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { api, saved } = useSession();
  const stations = useStations();
  const ladder = useRoleLadder();
  const roles = manageableRoles(saved.staff, ladder);
  const roleName = (role: Role) => roleLabel(t, role);

  const list = useQuery({ queryKey: keys.staff, queryFn: api.staff, retry: false, enabled: roles.length > 0 });
  const [draft, setDraft] = useState<Draft | null>(null);
  // The first PIN the app made for a new person (shown once, then only they know it after changing it).
  const [given, setGiven] = useState<{ name: string; pin: string } | null>(null);
  const save = useMutation({
    mutationFn: ({ d }: { d: Draft; first: FirstPin }) => {
      const body = staffBody(d);
      return d.id ? api.editStaff(d.id, body) : api.addStaff(body);
    },
    onSuccess: (_answer, { d, first }) => {
      setDraft(null);
      // The phone's digits are shown before saving; only a random PIN needs this one-time banner.
      setGiven(first.from === 'random' ? { name: d.name.trim(), pin: first.pin } : null);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.staff }),
  });
  const submit = (d: Draft) => {
    const first = firstPin(d, () => pinFromBytes(Crypto.getRandomBytes(4)));
    if (first) save.mutate({ d: { ...d, pin: first.pin }, first });
  };
  const link = useMutation({ mutationFn: (id: string) => api.telegramLink(id) });
  // Soft delete (owner 2026-12-20): «Oʻchirish» in the sheet, «Oʻchirilganlar» chips; the confirmation replaces the sheet.
  const removal = useStaffRemoval(saved.staff, roles.length > 0, () => setDraft(null));

  const open = (d: Draft) => {
    save.reset();
    link.reset();
    setDraft(d);
  };
  // The sign-in phone is write-only (the kassa never returns it): the field always starts empty = keep the stored one.
  const edit = (row: StaffRow) => open({ id: row.id, name: row.name, role: row.role, station: row.station, pin: '', active: row.active, phone: '' });
  const set = (patch: Partial<Draft>) => draft && setDraft({ ...draft, ...patch });
  // The director editing themselves keeps name and PIN only: switching yourself off or demoting yourself locks you out.
  const self = draft?.id != null && draft.id === saved.staff?.id;
  // An empty PIN on a new person is made by the app (phone digits or random); typed ones keep the kassa's 4–8 digits.
  const phonePin = draft === null ? null : defaultPin(draft);
  const pinOk = draft !== null && (draft.pin.trim() === '' ? firstPin(draft, () => '') !== null : /^\d{4,8}$/.test(draft.pin.trim()));
  const phoneOk = draft === null || staffPhoneOk(draft.phone);
  const rows = visibleStaff(list.data?.staff ?? [], removal.view);

  return (
    <Screen
      title={t('staff.title')}
      onBack={() => router.back()}
      actions={roles.length > 0 && list.data ? <IconButton icon="add" label={t('staff.add')} onPress={() => open(blank(roles[0] ?? 'waiter'))} /> : null}
    >
      {isApiError(list.error) && list.error.status === 404 ? <Banner tone="warning" message={t('staff.unsupported')} /> : null}
      {list.error && !(isApiError(list.error) && list.error.status === 404) ? <Banner tone="danger" message={messageOf(list.error, t)} /> : null}
      {given ? (
        <Banner
          tone="success"
          icon="check"
          message={t('staff.givenRandom', { name: given.name, pin: given.pin })}
          action={{ title: t('staff.givenOk'), onPress: () => setGiven(null) }}
        />
      ) : null}
      {saved.staff?.role === 'manager' ? (
        <Text variant="footnote" tone="muted">
          {t(ladder >= 2 ? 'staff.managerHint2' : 'staff.managerHint')}
        </Text>
      ) : null}
      <StaffViewChips removal={removal} />
      <DeletedStaffList removal={removal} />
      {rows.map((row) => (
        // A biznes egasi from the cloud is listed, never edited here (the kassa refuses it; the cloud manages him).
        <Card key={row.id} onPress={roles.includes(row.role) && !row.cloud_role ? () => edit(row) : undefined} accessibilityLabel={row.name}>
          <Row gap="sm">
            <Text variant="headline" strike={!row.active} shrink className="flex-1">
              {row.name}
            </Text>
            {row.telegram ? <Badge label="Telegram" tone="accent" /> : null}
          </Row>
          <Text variant="footnote" tone="muted">
            {[personRole(t, row), row.station ? stations.nameOf(row.station) : null, row.active ? null : t('staff.inactive')].filter(Boolean).join(' · ')}
          </Text>
        </Card>
      ))}

      <Sheet
        visible={draft !== null}
        title={draft?.id ? t('staff.edit') : t('staff.add')}
        onClose={() => setDraft(null)}
        footer={
          <Button
            title={t('staff.save')}
            block
            disabled={!draft || draft.name.trim() === '' || !pinOk || !phoneOk}
            loading={save.isPending}
            onPress={() => draft && submit(draft)}
          />
        }
      >
        {save.error ? <Banner tone="danger" message={messageOf(save.error, t)} /> : null}
        <PhoneClashRestore error={save.error} removal={removal} />
        <Input accessibilityLabel={t('staff.name')} placeholder={t('staff.name')} value={draft?.name ?? ''} onChangeText={(name) => set({ name })} />
        {self ? null : (
          <>
            <Text variant="section" tone="muted">
              {t('staff.role')}
            </Text>
            <ChipRow>
              {roles.map((role) => (
                <Chip key={role} label={roleName(role)} selected={draft?.role === role} onPress={() => set({ role })} />
              ))}
            </ChipRow>
          </>
        )}
        {draft?.role === 'cook' ? (
          <>
            <Text variant="section" tone="muted">
              {t('staff.station')}
            </Text>
            <ChipRow>
              <Chip label={t('station.all')} selected={draft.station === null} onPress={() => set({ station: null })} />
              {stations.list.map((s) => (
                <Chip key={s.id} label={stations.label(s)} selected={draft.station === s.id} onPress={() => set({ station: s.id })} />
              ))}
            </ChipRow>
          </>
        ) : null}
        <Input
          accessibilityLabel={draft?.id ? t('staff.pinKeep') : t('staff.pinAuto')}
          placeholder={draft?.id ? t('staff.pinKeep') : t('staff.pinAuto')}
          keyboardType="number-pad"
          maxLength={8}
          secureTextEntry
          value={draft?.pin ?? ''}
          onChangeText={(pin) => set({ pin: pin.replace(/\D/g, '') })}
        />
        <Input
          accessibilityLabel={t('staff.phone')}
          placeholder={t('staff.phone')}
          keyboardType="phone-pad"
          maxLength={20}
          invalid={!phoneOk}
          value={draft?.phone ?? ''}
          onChangeText={(phone) => set({ phone })}
        />
        {phoneOk ? null : (
          <Text variant="callout" tone="danger">
            {t('staff.phoneBad')}
          </Text>
        )}
        {phonePin ? (
          <Text variant="callout" tone="muted">
            {t('staff.pinFromPhone', { pin: phonePin })}
          </Text>
        ) : null}
        {self ? null : (
          <ChipRow>
            <Chip label={t('staff.active')} selected={draft?.active === true} onPress={() => set({ active: true })} />
            <Chip label={t('staff.inactive')} selected={draft?.active === false} onPress={() => set({ active: false })} />
          </ChipRow>
        )}
        {/* The Telegram link route is never relayed to a remote session (contract): only on the restaurant Wi-Fi. */}
        {draft?.id && !isRemote(saved) ? (
          <>
            <Button title={t('staff.link')} icon="send" variant="secondary" loading={link.isPending} onPress={() => draft.id && link.mutate(draft.id)} />
            {link.error ? <Banner tone="danger" message={messageOf(link.error, t)} /> : null}
            {link.data ? (
              <Text variant="body">{link.data.url ? t('staff.linkHint', { code: link.data.code }) : t('staff.linkNoBot', { code: link.data.code })}</Text>
            ) : null}
            {link.data?.url ? (
              <Button title={t('staff.linkOpen')} variant="ghost" onPress={() => link.data?.url && Linking.openURL(link.data.url).catch(() => undefined)} />
            ) : null}
          </>
        ) : null}
        <StaffDeleteButton id={draft?.id} rows={list.data?.staff} removal={removal} />
      </Sheet>
      <StaffRemovalSheet removal={removal} />
    </Screen>
  );
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking } from 'react-native';

import { Badge } from '@/components/atoms/badge';
import { Button } from '@/components/atoms/button';
import { Chip, IconButton } from '@/components/atoms/controls';
import { DeletedStaffList, PhoneClashRestore, StaffDeleteButton, StaffRemovalSheet, StaffViewChips } from '@/components/domain/staff-delete';
import { Banner } from '@/components/molecules/banner';
import { Card, ChipRow } from '@/components/molecules/basics';
import { Field } from '@/components/molecules/field';
import { Sheet } from '@/components/molecules/sheet';
import { Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import { keys } from '@/data/api';
import type { Role, StaffRow } from '@/data/contract';
import { isApiError } from '@/data/http';
import { isRemote } from '@/data/endpoint';
import { useSession } from '@/data/session';
import { defaultPin, firstPin, manageableRoles, newPersonRoles, offeredRoles, pinFromBytes, staffBody, staffPhoneOk, type FirstPin, type StaffDraft } from '@/data/staff';
import { useStaffRemoval, visibleStaff } from '@/data/staff-removal';
import { useStations } from '@/data/stations';
import { useFeaturesOff, useRoleLadder } from '@/data/version';
import { personRole, roleLabel, useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';
import { usePlain } from '@/theme/plain';

type Draft = StaffDraft;
const blank = (role: Role): Draft => ({ id: null, name: '', role, station: null, pin: '', active: true, phone: '' });

/**
 * Staff (kassa 0.1.5), same rules as the kassa Admin → Xodimlar: the director adds and edits anyone, the manager only
 * waiters and kitchen staff. A PIN is set here; the person links Telegram once for code login.
 */
export default function StaffScreen() {
  const { t } = useT();
  const plain = usePlain();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { api, saved } = useSession();
  const stations = useStations();
  const ladder = useRoleLadder();
  const roles = manageableRoles(saved.staff, ladder);
  // Cook and cashier leave the form where the restaurant switched them off; everyone listed stays editable (`roles`).
  const off = useFeaturesOff();
  const offered = newPersonRoles(offeredRoles(roles, off));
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
  // Plain mode: people sign in with their phone number, so a new person needs one; their first PIN is made from it. A PIN
  // is typed only to replace one, or when the kassa says that one is taken.
  const isNew = draft !== null && draft.id === null;
  const pinTaken = isApiError(save.error, 'pin_taken');
  const madeFromPhone = plain && isNew && pinTaken && save.variables?.first.from === 'phone';
  // Two phones with the same last four digits: nobody typed that PIN, so the sheet says where it came from and asks for
  // another one, until it is typed or the number is corrected.
  const phoneClash = madeFromPhone && save.variables?.d.phone === draft.phone;
  const saveError = madeFromPhone && !phoneClash ? null : save.error;
  const askPin = !plain || !isNew || draft.pin !== '' || (pinTaken && !madeFromPhone) || phoneClash;
  const pinMissing = phoneClash && draft.pin.trim() === '';
  const phoneMissing = plain && isNew && draft.phone.trim() === '';
  // «Ishlayapti / Ishlamayapti» repeats «Oʻchirish» where the kassa has it: shown only for someone already switched off.
  const wasOff = list.data?.staff.some((row) => row.id === draft?.id && !row.active) === true;
  const askActive = !self && (!plain || (!isNew && (wasOff || !removal.supported)));
  const roleChoices = isNew ? offered : offeredRoles(roles, off, list.data?.staff.find((row) => row.id === draft?.id)?.role ?? null);
  const add = () => open(blank(offered[0] ?? 'waiter'));
  const canAdd = roles.length > 0 && list.data !== undefined;
  const rows = visibleStaff(list.data?.staff ?? [], removal.view);

  return (
    <Screen
      title={t('staff.title')}
      onBack={() => router.back()}
      actions={canAdd && !plain ? <IconButton icon="add" label={t('staff.add')} onPress={add} /> : null}
      footer={canAdd && plain && removal.view === 'current' ? <Button title={t('staff.add')} icon="add" size="lg" onPress={add} block /> : undefined}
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
          {t(off && !offered.includes('cook') && !offered.includes('cashier') ? 'staff.managerHint3' : ladder >= 2 ? 'staff.managerHint2' : 'staff.managerHint')}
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
            {row.telegram && !plain ? <Badge label="Telegram" tone="accent" /> : null}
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
        // Plain mode: a refused save starts the sheet at the top again, where the reason is, and the keyboard goes away.
        scrollKey={plain && save.error ? String(save.submittedAt) : 'form'}
        footer={
          <Button
            title={t('staff.save')}
            block
            disabled={!draft || draft.name.trim() === '' || !pinOk || !phoneOk || phoneMissing || pinMissing}
            loading={save.isPending}
            onPress={() => draft && submit(draft)}
          />
        }
      >
        {saveError ? <Banner tone="danger" message={phoneClash ? t('staff.pinPhoneTaken') : messageOf(saveError, t)} /> : null}
        <PhoneClashRestore error={save.error} removal={removal} />
        {plain && isNew ? (
          <Text variant="body" tone="muted">
            {t('staff.newHint')}
          </Text>
        ) : null}
        <Field label={t('staff.name')} value={draft?.name ?? ''} onChangeText={(name) => set({ name })} />
        {self || (plain && roleChoices.length === 1) ? null : (
          <>
            <Text variant="section" tone="muted">
              {t('staff.role')}
            </Text>
            <ChipRow>
              {roleChoices.map((role) => (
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
        {askPin ? (
          <Field
            label={draft?.id ? t('staff.pinKeep') : t(plain ? 'staff.pinNew' : 'staff.pinAuto')}
            keyboardType="number-pad"
            maxLength={8}
            // Plain mode: a new person's PIN is told to them, so the manager must be able to read it.
            secureTextEntry={!(plain && isNew)}
            value={draft?.pin ?? ''}
            onChangeText={(pin) => set({ pin: pin.replace(/\D/g, '') })}
          />
        ) : null}
        <Field
          label={t(plain && !isNew ? 'staff.phoneKeep' : 'staff.phone')}
          example="90 123 45 67"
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
        {phonePin && !phoneClash ? (
          <Text variant="callout" tone="muted">
            {t('staff.pinFromPhone', { pin: phonePin })}
          </Text>
        ) : null}
        {!askActive ? null : (
          <ChipRow>
            <Chip label={t('staff.active')} selected={draft?.active === true} onPress={() => set({ active: true })} />
            <Chip label={t('staff.inactive')} selected={draft?.active === false} onPress={() => set({ active: false })} />
          </ChipRow>
        )}
        {/* The Telegram link route is never relayed to a remote session (contract): only on the restaurant Wi-Fi. */}
        {draft?.id && !isRemote(saved) && !plain ? (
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

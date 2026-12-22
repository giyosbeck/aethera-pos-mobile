import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/atoms/button';
import { Chip, Stepper } from '@/components/atoms/controls';
import { Input } from '@/components/atoms/input';
import { ReservationCard } from '@/components/domain/bron';
import { BronFormSheet } from '@/components/domain/bron-form';
import { Banner } from '@/components/molecules/banner';
import { Card, ChipRow, EmptyState } from '@/components/molecules/basics';
import { Sheet } from '@/components/molecules/sheet';
import { Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import { keys } from '@/data/api';
import {
  bronAddParams,
  bronDays,
  bronParams,
  canBook,
  canCancelBron,
  canEditBron,
  canSetWarn,
  freeForArrival,
  headerOf,
  shortDay,
  stepWarn,
  toReservationPatch,
  warnParts,
  type BronHeader,
} from '@/data/bron';
import type { Reservation, ReservationItem } from '@/data/contract';
import { isApiError } from '@/data/http';
import { useSession } from '@/data/session';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';

/**
 * «Bronlar» (kassa 0.1.14): the brons of a day (from the kassa's today), a new one (header here, dishes in the menu),
 * «Keldi» (another free table when walk-ins hold its own), a booked one changed (header here, more dishes in the menu),
 * cancel with a reason, a held dish off; the manager / director sets how early a table warns. Opened from the waiter
 * home (or a table's «Bron qilish», which preselects it).
 */
export default function BronScreen() {
  const { t, nameOf } = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { api, saved } = useSession();
  const staff = saved.staff;
  // `day`: opened from a table's «Keldi» that the kassa refused, on that bron's day.
  const { tableId, day: dayParam } = useLocalSearchParams<{ tableId?: string; day?: string }>();
  const refresh = () => Promise.all(['reservations', 'tables'].map((root) => queryClient.invalidateQueries({ queryKey: [root] })));

  // The kassa's today: the list asked without a day says which day it is (not the phone clock).
  const first = useQuery({ queryKey: keys.reservations('today'), queryFn: () => api.reservations() });
  const today = first.data?.day;
  const [picked, setPicked] = useState<string | null>(dayParam ?? null);
  const other = useQuery({ queryKey: keys.reservations(picked ?? ''), queryFn: () => api.reservations(picked ?? undefined), enabled: picked !== null && picked !== today });
  const shown = picked === null || picked === today ? first : other;
  const days = today ? bronDays(today) : [];
  const tables = useQuery({ queryKey: keys.tables, queryFn: api.tables });
  // Today's stop-list on today's brons: the dishes «Keldi» would refuse now are marked (later days are not checked).
  const menu = useQuery({ queryKey: keys.menu, queryFn: api.menu, staleTime: 60_000 });
  const soldOut = new Set((menu.data?.categories ?? []).flatMap((c) => c.items.filter((i) => i.stopped === true).map((i) => i.id)));
  const zones = tables.data?.zones ?? [];

  const [form, setForm] = useState<{ key: number; tableId: string | null } | null>(tableId ? { key: 1, tableId } : null);
  const pick = (header: BronHeader) => {
    setForm(null);
    // Back from the menu, the list shows the day just booked (else it looks unsaved and gets booked twice).
    setPicked(header.day);
    router.push({ pathname: '/waiter/menu/[id]', params: bronParams(header) });
  };

  // A booked bron changed: only what the form changed is sent; the list follows it to its (new) day.
  const [editing, setEditing] = useState<Reservation | null>(null);
  const update = useMutation({
    mutationFn: (args: { bron: Reservation; header: BronHeader }) => {
      const patch = toReservationPatch(headerOf(args.bron), args.header);
      return patch ? api.updateReservation(args.bron.id, patch) : Promise.resolve({ reservation: args.bron });
    },
    onSuccess: ({ reservation }, args) => {
      setEditing((open) => (open?.id === args.bron.id ? null : open));
      setPicked(reservation.day);
    },
    onSettled: refresh,
  });
  const startEdit = (bron: Reservation) => {
    update.reset();
    setEditing(bron);
  };
  const addDishes = (bron: Reservation) => router.push({ pathname: '/waiter/menu/[id]', params: bronAddParams(bron) });

  const goOrder = (id: string) => router.push({ pathname: '/waiter/order/[id]', params: { id } });
  // «Keldi»: on its own table, or — when walk-ins hold it — on a free table the waiter picks (the bron moves there).
  const [moving, setMoving] = useState<Reservation | null>(null);
  const arrive = useMutation({
    mutationFn: (args: { bron: Reservation; tableId?: string }) => api.arrived(args.bron.id, args.tableId),
    onSuccess: ({ order }) => {
      setMoving(null);
      void refresh();
      goOrder(order.id);
    },
    onError: (error, args) => {
      if (isApiError(error, 'table_busy')) setMoving(args.bron);
    },
  });
  // A held dish off the bron: asked first (the phone cannot add it back).
  const [removing, setRemoving] = useState<{ bron: Reservation; item: ReservationItem } | null>(null);
  const remove = useMutation({
    mutationFn: (args: { bron: Reservation; item: ReservationItem }) => api.removeReservationItem(args.bron.id, args.item.id),
    // The «bron_unavailable» banner told the waiter to take the dish off: it is answered now.
    onSuccess: (_, args) => {
      arrive.reset();
      // Only the sheet of the dish just removed closes (another may be open by now).
      setRemoving((open) => (open?.item.id === args.item.id ? null : open));
    },
    onSettled: refresh,
  });
  const startRemove = (bron: Reservation, item: ReservationItem) => {
    remove.reset();
    setRemoving({ bron, item });
  };
  const [cancelling, setCancelling] = useState<Reservation | null>(null);
  const [reason, setReason] = useState('');
  const cancel = useMutation({
    mutationFn: (args: { bron: Reservation; reason: string }) => api.cancelReservation(args.bron.id, args.reason),
    onSuccess: () => setCancelling(null),
    onSettled: refresh,
  });
  const startCancel = (bron: Reservation) => {
    cancel.reset();
    setReason('');
    setCancelling(bron);
  };

  const settings = useQuery({ queryKey: keys.reservationSettings, queryFn: api.reservationSettings, enabled: canSetWarn(staff) });
  // Taps change the shown value at once and add up; the kassa gets the last one, once, after the taps stop.
  const [warnDraft, setWarnDraft] = useState<number | null>(null);
  const setWarn = useMutation({
    mutationFn: (minutes: number) => api.setReservationSettings(minutes),
    onSuccess: (next, sent) => {
      queryClient.setQueryData(keys.reservationSettings, next);
      // A tap made while this one was on its way is still to be saved; otherwise show the kassa's value.
      setWarnDraft((draft) => (draft === sent ? null : draft));
    },
    onError: () => setWarnDraft(null),
    onSettled: refresh,
  });
  const kassaWarn = settings.data?.warn_min;
  const saveWarn = setWarn.mutate;
  useEffect(() => {
    if (warnDraft === null || warnDraft === kassaWarn) return undefined;
    const timer = setTimeout(() => saveWarn(warnDraft), 700);
    return () => clearTimeout(timer);
  }, [warnDraft, kassaWarn, saveWarn]);
  // Leaving the screen within those 700 ms still saves what the screen showed.
  const pendingWarn = useRef({ draft: warnDraft, kassa: kassaWarn });
  useEffect(() => {
    pendingWarn.current = { draft: warnDraft, kassa: kassaWarn };
  }, [warnDraft, kassaWarn]);
  useEffect(
    () => () => {
      const { draft, kassa } = pendingWarn.current;
      if (draft !== null && draft !== kassa) saveWarn(draft);
    },
    [saveWarn],
  );
  const warnMin = warnDraft ?? kassaWarn ?? 180;
  const changeWarn = (up: boolean) => {
    const next = stepWarn(warnMin, up);
    // Back to what the kassa holds, nothing on its way: no draft (a later change by another manager shows as is).
    setWarnDraft(next === kassaWarn && !setWarn.isPending ? null : next);
  };
  const warn = warnParts(warnMin);
  const warnText =
    warn.minutes === 0
      ? t('bron.hours', { n: warn.hours })
      : warn.hours === 0
        ? t('bron.minutes', { n: warn.minutes })
        : `${t('bron.hours', { n: warn.hours })} ${t('bron.minutes', { n: warn.minutes })}`;

  const error = shown.error ?? (arrive.error && !isApiError(arrive.error, 'table_busy') ? arrive.error : null) ?? setWarn.error;
  const free = freeForArrival(zones, moving?.zone_name);
  const day = picked ?? today;

  return (
    <Screen
      title={t('bron.title')}
      subtitle={staff?.name}
      onBack={() => router.back()}
      toolbar={
        <ChipRow>
          {days.map((d, i) => (
            <Chip key={d} label={i === 0 ? t('bron.today') : i === 1 ? t('bron.tomorrow') : shortDay(d)} selected={d === day} onPress={() => setPicked(d)} />
          ))}
        </ChipRow>
      }
      footer={canBook(staff) && today ? <Button title={t('bron.new')} icon="add" onPress={() => setForm({ key: Date.now(), tableId: null })} block /> : undefined}
    >
      {error ? <Banner tone="danger" message={messageOf(error, t)} /> : null}
      {shown.data && shown.data.reservations.length === 0 ? <EmptyState icon="calendar" message={t('bron.none')} /> : null}
      {(shown.data?.reservations ?? []).map((bron) => (
        <ReservationCard
          key={bron.id}
          bron={bron}
          arriving={arrive.isPending && arrive.variables?.bron.id === bron.id}
          onArrived={() => arrive.mutate({ bron })}
          onEdit={canEditBron(staff) ? () => startEdit(bron) : undefined}
          onAddDishes={canEditBron(staff) ? () => addDishes(bron) : undefined}
          onCancel={canCancelBron(staff, bron) ? () => startCancel(bron) : undefined}
          onRemoveItem={(item) => startRemove(bron, item)}
          onOpenBill={bron.order_id ? () => goOrder(bron.order_id!) : undefined}
          soldOut={today !== undefined && bron.day <= today ? soldOut : undefined}
        />
      ))}
      {canSetWarn(staff) && settings.data ? (
        <Card>
          <Text variant="headline">{t('bron.warnSetting', { h: warnText })}</Text>
          <Stepper
            value={warnMin / 60}
            display={warn.minutes === 0 ? String(warn.hours) : `${warn.hours}:${String(warn.minutes).padStart(2, '0')}`}
            min={0}
            max={24}
            onChange={(h) => changeWarn(h > warnMin / 60)}
            label={t('bron.warnSetting', { h: warnText })}
          />
          <Text variant="footnote" tone="muted">
            {t('bron.warnSettingHint')}
          </Text>
        </Card>
      ) : null}

      {form && today ? (
        <BronFormSheet
          key={form.key}
          visible
          zones={zones}
          days={days}
          initialDay={day ?? today}
          initialTableId={form.tableId}
          onClose={() => setForm(null)}
          onPick={pick}
        />
      ) : null}

      {editing && today ? (
        <BronFormSheet
          key={editing.id}
          visible
          zones={zones}
          days={days}
          initialDay={editing.day}
          initialTableId={editing.table_id}
          onClose={() => setEditing(null)}
          onPick={(header) => !update.isPending && update.mutate({ bron: editing, header })}
          edit={{
            from: headerOf(editing),
            title: t('bron.editTitle', { time: editing.time, table: editing.table_name }),
            saving: update.isPending,
            banner: update.error ? <Banner tone="danger" message={messageOf(update.error, t)} /> : undefined,
          }}
        />
      ) : null}

      <Sheet visible={moving !== null} title={t('bron.pickTable')} onClose={() => setMoving(null)}>
        {arrive.error && !isApiError(arrive.error, 'table_busy') ? <Banner tone="danger" message={messageOf(arrive.error, t)} /> : null}
        <Text variant="callout">{t('bron.pickTableHint', { table: moving?.table_name ?? '' })}</Text>
        {free.length === 0 ? <EmptyState icon="table" message={t('bron.noFreeTable')} /> : null}
        <Row wrap gap="sm">
          {free.map(({ zone, table }) => (
            <Chip key={table.id} label={`${table.name} · ${zone.name}`} selected={false} onPress={() => moving && !arrive.isPending && arrive.mutate({ bron: moving, tableId: table.id })} />
          ))}
        </Row>
      </Sheet>

      <Sheet
        visible={cancelling !== null}
        title={cancelling ? t('bron.cancelTitle', { time: cancelling.time, table: cancelling.table_name }) : ''}
        onClose={() => setCancelling(null)}
        footer={
          <Button
            title={t('bron.cancel')}
            icon="close"
            variant="destructive"
            disabled={reason.trim() === ''}
            loading={cancel.isPending}
            onPress={() => cancelling && cancel.mutate({ bron: cancelling, reason: reason.trim() })}
            block
          />
        }
      >
        {cancel.error ? <Banner tone="danger" message={messageOf(cancel.error, t)} /> : null}
        <Input accessibilityLabel={t('bron.cancelReason')} placeholder={t('bron.cancelReason')} value={reason} onChangeText={setReason} maxLength={200} />
      </Sheet>

      <Sheet
        visible={removing !== null}
        title={removing ? t('bron.removeDish', { name: nameOf(removing.item) }) : ''}
        onClose={() => setRemoving(null)}
        footer={
          <Button
            title={t('bron.removeConfirm')}
            icon="close"
            variant="destructive"
            loading={remove.isPending}
            onPress={() => removing && remove.mutate(removing)}
            block
          />
        }
      >
        {remove.error ? <Banner tone="danger" message={messageOf(remove.error, t)} /> : null}
        {removing ? (
          <Text variant="callout">
            {t('bron.removeHint', { time: removing.bron.time, table: removing.bron.table_name, name: nameOf(removing.item), qty: removing.item.qty })}
          </Text>
        ) : null}
      </Sheet>
    </Screen>
  );
}

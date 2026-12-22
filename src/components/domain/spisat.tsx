import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { useState } from 'react';

import { Button } from '@/components/atoms/button';
import { Chip } from '@/components/atoms/controls';
import { Input } from '@/components/atoms/input';
import { Banner } from '@/components/molecules/banner';
import { Card, ChipRow, EmptyState, SectionTitle } from '@/components/molecules/basics';
import { Sheet } from '@/components/molecules/sheet';
import { Box, Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { keys } from '@/data/api';
import type { DishDay, SpisatRequest, StationDay, Writeoff } from '@/data/contract';
import { voidReason } from '@/data/purchases';
import { clock } from '@/data/sales';
import { useSession } from '@/data/session';
import {
  canVoidWriteOff,
  canWriteOff,
  daysOn,
  dishOnDay,
  toSpisatRequest,
  unwritten,
  useSpisatSupport,
  writeOffDays,
  type SpisatChoice,
} from '@/data/spisat';
import { useStations } from '@/data/stations';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';

/** Tier 3: one dish's day — zagotovka · sotildi · spisat (· otkaz) · qoldi; «Spisat» while something is left on a day one may. */
export function DishDayRow({ item, onSpisat }: { item: DishDay; onSpisat?: () => void }) {
  const { t } = useT();
  const missing = unwritten(item.qoldi);
  return (
    <Card>
      <Row gap="md" align="center">
        <Box flex shrink gap="xxs">
          <Text variant="headline">{item.name_uz}</Text>
          <Text variant="footnote" tone="muted" tabular>
            {(item.otkaz ?? 0) > 0
              ? t('spisat.figuresOtkaz', { z: item.jami, s: item.sotildi, w: item.spisat, o: item.otkaz ?? 0, q: item.qoldi })
              : t('spisat.figures', { z: item.jami, s: item.sotildi, w: item.spisat, q: item.qoldi })}
          </Text>
          {missing !== null ? (
            <Text variant="footnote" tone="danger">
              {t('spisat.unwritten', { n: missing })}
            </Text>
          ) : null}
        </Box>
        {onSpisat && item.qoldi > 0 ? <Button title={t('spisat.action')} icon="remove" size="sm" variant="destructive" onPress={onSpisat} /> : null}
      </Row>
    </Card>
  );
}

/** Tier 3: one write-off in the day's list; a cancelled one is struck through with its reason. Tap = cancel (manager). */
export function WriteoffRow({ writeoff, onPress }: { writeoff: Writeoff; onPress?: () => void }) {
  const { t } = useT();
  const voided = writeoff.voided_at !== null;
  return (
    <Card onPress={voided ? undefined : onPress} accessibilityLabel={`${writeoff.name_uz} × ${writeoff.qty}`}>
      <Text variant="headline" tone={voided ? 'faint' : 'default'} strike={voided}>
        {`${writeoff.name_uz} × ${writeoff.qty}`}
      </Text>
      <Text variant="footnote" tone="muted">
        {[clock(writeoff.created_at), writeoff.staff_name, writeoff.reason].filter(Boolean).join(' · ')}
      </Text>
      {voided ? (
        <Text variant="footnote" tone="danger">
          {t('spisat.voided', { reason: writeoff.void_reason ?? '' })}
        </Text>
      ) : null}
    </Card>
  );
}

/** Tier 3: a station's day — its dishes with «Spisat», and what nobody wrote off yet («hozircha» while the day is open). */
function StationDayView({ day, onSpisat }: { day: StationDay; onSpisat?: (item: DishDay) => void }) {
  const { t } = useT();
  const { nameOf } = useStations();
  const line = t('spisat.stationLine', { s: day.spisat, h: day.hisobsiz });
  return (
    <Box gap="sm">
      <SectionTitle
        title={nameOf(day.station)}
        trailing={
          <Text variant="footnote" tone={day.hisobsiz > 0 ? 'warning' : 'muted'}>
            {day.final ? line : `${line} (${t('spisat.live')})`}
          </Text>
        }
      />
      {day.items.map((item) => (
        <DishDayRow key={item.menu_item_id} item={item} onSpisat={onSpisat ? () => onSpisat(item) : undefined} />
      ))}
    </Box>
  );
}

const newRef = () => Crypto.randomUUID();

/**
 * Tier 3 organism inside «Zagotovka» (owner 2026-12-10, kassa 0.1.13): what each dish made · sold · wrote off · has left,
 * «Spisat» per dish, and the day's write-offs. The cook sees today at their own station; a manager or the director picks
 * today or yesterday and the station (`station` = the screen's chip, null = all), and cancels a write-off with a reason.
 * Hidden on an older kassa (404); a cook without a station sees the kassa's own message (set it in Xodimlar).
 */
export function SpisatSection({ station }: { station: string | null }) {
  const { t } = useT();
  const queryClient = useQueryClient();
  const { api, saved } = useSession();
  const allowed = canWriteOff(saved.staff);
  const support = useSpisatSupport(allowed);
  const on = allowed && support !== 'no';
  const filter = station ?? 'all';
  const days = useQuery({
    queryKey: keys.stationDays(filter),
    queryFn: () => api.stationDays(station ?? undefined),
    retry: false,
    enabled: on,
  });
  // Today is the kassa's (`to`), not the phone clock: the write-off goes to the day on screen.
  const today = days.data?.to;
  const [back, setBack] = useState(0);
  const choices = today ? writeOffDays(saved.staff, today) : [];
  const day = choices[Math.min(back, choices.length - 1)];
  const list = useQuery({
    queryKey: keys.spisat(day ?? '', filter),
    queryFn: () => api.spisatList(day, station ?? undefined),
    retry: false,
    enabled: on && day !== undefined,
  });
  const refresh = () =>
    Promise.all(['stationDays', 'spisat', 'stock'].map((root) => queryClient.invalidateQueries({ queryKey: [root] })));

  // The sheet keeps the day it was opened on: a refetch after midnight moves «today», never the write-off's day.
  const [target, setTarget] = useState<{ item: DishDay; day: string } | null>(null);
  const [choice, setChoice] = useState<SpisatChoice>({ all: true });
  const [reason, setReason] = useState('');
  // client_ref stays while the sheet is unchanged: a second tap after a lost answer writes nothing twice.
  const [ref, setRef] = useState(newRef);
  const write = useMutation({ mutationFn: (body: SpisatRequest) => api.spisat(body), onSuccess: () => setTarget(null), onSettled: refresh });
  const open = (item: DishDay, onDay: string) => {
    write.reset();
    setChoice({ all: true });
    setReason('');
    setRef(newRef());
    setTarget({ item, day: onDay });
  };
  const edit = (apply: () => void) => {
    apply();
    setRef(newRef());
  };

  const [voiding, setVoiding] = useState<Writeoff | null>(null);
  const [why, setWhy] = useState('');
  const cancel = useMutation({
    mutationFn: (args: { id: string; reason: string }) => api.voidSpisat(args.id, args.reason),
    onSuccess: () => setVoiding(null),
    onSettled: refresh,
  });
  const startVoid = (writeoff: Writeoff) => {
    cancel.reset();
    setWhy('');
    setVoiding(writeoff);
  };

  if (!on) return null;
  const shown = day ? daysOn(days.data?.days ?? [], day) : [];
  // The dish as the kassa has it now (a refetch after a sale or a refused «too_many» updates «Hammasi (N)»).
  const current = target ? dishOnDay(days.data?.days ?? [], target.day, target.item) : null;
  const request = target && current ? toSpisatRequest(current, target.day, choice, reason, ref) : null;
  const voidWhy = voidReason(why);
  const voids = canVoidWriteOff(saved.staff);

  return (
    <Box gap="md">
      <SectionTitle title={t('spisat.section')} />
      <Text variant="footnote" tone="muted">
        {t('spisat.hint')}
      </Text>
      {days.error ? (
        <Banner tone="danger" message={messageOf(days.error, t)} action={{ title: t('common.retry'), onPress: () => void days.refetch() }} />
      ) : null}
      {choices.length > 1 ? (
        <ChipRow>
          {choices.map((d, i) => (
            <Chip key={d} label={i === 0 ? t('spisat.today') : t('spisat.yesterday')} selected={d === day} onPress={() => setBack(i)} />
          ))}
        </ChipRow>
      ) : null}
      {days.data && shown.length === 0 ? <EmptyState icon="batch" message={t('spisat.none')} /> : null}
      {shown.map((d) => (
        <StationDayView key={`${d.day}-${d.station}`} day={d} onSpisat={(item) => open(item, d.day)} />
      ))}
      {list.data ? (
        <Box gap="sm">
          <SectionTitle title={t('spisat.history')} />
          {list.data.items.length === 0 ? (
            <Text variant="footnote" tone="muted">
              {t('spisat.historyNone')}
            </Text>
          ) : (
            list.data.items.map((w) => <WriteoffRow key={w.id} writeoff={w} onPress={voids ? () => startVoid(w) : undefined} />)
          )}
        </Box>
      ) : null}

      <Sheet
        visible={target !== null}
        title={current ? t('spisat.sheetTitle', { name: current.name_uz }) : ''}
        onClose={() => setTarget(null)}
        footer={
          <Button
            title={t('spisat.submit', { n: request?.qty ?? 0 })}
            icon="remove"
            variant="destructive"
            block
            disabled={request === null}
            loading={write.isPending}
            onPress={() => request && write.mutate(request)}
          />
        }
      >
        {write.error ? <Banner tone="danger" message={messageOf(write.error, t)} /> : null}
        {current ? (
          <>
            <Text variant="headline">{t('spisat.left', { n: current.qoldi })}</Text>
            <ChipRow>
              <Chip label={t('spisat.all', { n: current.qoldi })} selected={choice.all} onPress={() => edit(() => setChoice({ all: true }))} />
              <Chip label={t('spisat.part')} selected={!choice.all} onPress={() => edit(() => setChoice({ all: false, qty: '' }))} />
            </ChipRow>
            {choice.all ? null : (
              <Input
                large
                accessibilityLabel={t('spisat.qty', { n: current.qoldi })}
                placeholder={t('spisat.qty', { n: current.qoldi })}
                keyboardType="number-pad"
                value={choice.qty}
                invalid={choice.qty !== '' && request === null}
                onChangeText={(qty) => edit(() => setChoice({ all: false, qty }))}
                maxLength={6}
              />
            )}
            <Input
              accessibilityLabel={t('spisat.reason')}
              placeholder={t('spisat.reason')}
              value={reason}
              onChangeText={(text) => edit(() => setReason(text))}
              maxLength={200}
            />
          </>
        ) : null}
      </Sheet>

      <Sheet
        visible={voiding !== null}
        title={voiding ? t('spisat.voidTitle', { name: voiding.name_uz, n: voiding.qty }) : ''}
        onClose={() => setVoiding(null)}
        footer={
          <Button
            title={t('spisat.void')}
            icon="close"
            variant="destructive"
            block
            disabled={voidWhy === null}
            loading={cancel.isPending}
            onPress={() => voiding && voidWhy && cancel.mutate({ id: voiding.id, reason: voidWhy })}
          />
        }
      >
        {cancel.error ? <Banner tone="danger" message={messageOf(cancel.error, t)} /> : null}
        <Input accessibilityLabel={t('spisat.voidReason')} placeholder={t('spisat.voidReason')} value={why} onChangeText={setWhy} maxLength={200} />
      </Sheet>
    </Box>
  );
}

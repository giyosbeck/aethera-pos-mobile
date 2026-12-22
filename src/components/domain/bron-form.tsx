import { useState, type ReactNode } from 'react';

import { Button } from '@/components/atoms/button';
import { Chip, Stepper } from '@/components/atoms/controls';
import { Input } from '@/components/atoms/input';
import { Sheet } from '@/components/molecules/sheet';
import { Row, Stack } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { hhmm, shortDay, splitTime, type BronHeader } from '@/data/bron';
import type { Zone } from '@/data/contract';
import { useT } from '@/i18n';

const MINUTES = [0, 15, 30, 45];

export type BronFormSheetProps = {
  visible: boolean;
  zones: readonly Zone[];
  /** From the kassa's today (`GET /v1/reservations` `day`), first = today. */
  days: readonly string[];
  initialDay: string;
  initialTableId: string | null;
  onClose: () => void;
  /** Header chosen: a new bron's dishes are picked next (menu, bron mode); an edit is saved. */
  onPick: (header: BronHeader) => void;
  /** Edit a booked bron: the form starts from it and «Saqlash» saves it (no menu). */
  edit?: { from: BronHeader; title: string; saving: boolean; banner?: ReactNode };
};

/**
 * Tier 3 organism (kassa 0.1.14): a bron's header — table, day, time (hour + quarter), guests, note — new, or a booked
 * one changed. Remount it (`key`) to start fresh. Everything is a tap: no free-typed date or time to get wrong.
 */
export function BronFormSheet({ visible, zones, days, initialDay, initialTableId, onClose, onPick, edit }: BronFormSheetProps) {
  const { t } = useT();
  const from = edit?.from;
  const start = splitTime(from?.time ?? '');
  const [tableId, setTableId] = useState(from?.tableId ?? initialTableId);
  const [day, setDay] = useState(from?.day ?? initialDay);
  const [hour, setHour] = useState(start.hour);
  const [minute, setMinute] = useState(start.minute);
  const [guests, setGuests] = useState(from?.guests ?? 2);
  const [note, setNote] = useState(from?.note ?? '');
  const zone = zones.find((z) => z.tables.some((x) => x.id === tableId)) ?? null;
  const table = zone?.tables.find((x) => x.id === tableId) ?? null;
  // A booked bron keeps its own day and minute on offer (a past day, a kassa-set :10) next to the usual chips.
  const dayChoices = from && !days.includes(from.day) ? [from.day, ...days] : days;
  const minuteChoices = MINUTES.includes(start.minute) ? MINUTES : [...MINUTES, start.minute].sort((a, b) => a - b);
  const dayLabel = (d: string) => (d === days[0] ? t('bron.today') : d === days[1] ? t('bron.tomorrow') : shortDay(d));
  // A booked bron whose table is no longer listed (switched off at the kassa) keeps it: time / guests still change.
  const kept = from !== undefined && table === null && tableId === from.tableId;
  const picked = () => {
    const where = table && zone ? { tableId: table.id, tableName: table.name, zoneName: zone.name } : kept ? from : null;
    if (where) onPick({ tableId: where.tableId, tableName: where.tableName, zoneName: where.zoneName, day, time: hhmm(hour, minute), guests, note });
  };

  return (
    <Sheet
      visible={visible}
      title={edit ? edit.title : t('bron.new')}
      onClose={onClose}
      footer={
        edit ? (
          <Button title={t('bron.save')} icon="check" disabled={table === null && !kept} loading={edit.saving} onPress={picked} block />
        ) : (
          <Button title={t('bron.pickDishes')} icon="cart" disabled={table === null} onPress={picked} block />
        )
      }
    >
      {edit?.banner ?? null}
      <Text variant="section" tone="muted">
        {t('bron.table')}
      </Text>
      {zones.map((zone) => (
        <Stack key={zone.id} gap="xs">
          <Text variant="footnote" tone="muted">
            {zone.name}
          </Text>
          <Row wrap gap="sm">
            {zone.tables.map((x) => (
              <Chip key={x.id} label={x.name} selected={x.id === tableId} onPress={() => setTableId(x.id)} />
            ))}
          </Row>
        </Stack>
      ))}
      <Text variant="section" tone="muted">
        {t('bron.day')}
      </Text>
      <Row wrap gap="sm">
        {dayChoices.map((d) => (
          <Chip key={d} label={dayLabel(d)} selected={d === day} onPress={() => setDay(d)} />
        ))}
      </Row>
      <Text variant="section" tone="muted">
        {t('bron.time')}: {hhmm(hour, minute)}
      </Text>
      <Stepper value={hour} min={0} max={23} onChange={setHour} label={t('bron.hour')} />
      <Row wrap gap="sm">
        {minuteChoices.map((m) => (
          <Chip key={m} label={`:${String(m).padStart(2, '0')}`} selected={m === minute} onPress={() => setMinute(m)} />
        ))}
      </Row>
      <Text variant="section" tone="muted">
        {t('bron.guests')}
      </Text>
      <Stepper value={guests} min={1} max={500} onChange={setGuests} label={t('bron.guests')} />
      <Input accessibilityLabel={t('bron.note')} placeholder={t('bron.note')} value={note} onChangeText={setNote} maxLength={200} />
    </Sheet>
  );
}

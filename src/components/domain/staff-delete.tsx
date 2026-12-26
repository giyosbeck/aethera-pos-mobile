import { Button } from '@/components/atoms/button';
import { Chip } from '@/components/atoms/controls';
import { Banner } from '@/components/molecules/banner';
import { Card, ChipRow, EmptyState } from '@/components/molecules/basics';
import { Sheet } from '@/components/molecules/sheet';
import { Text } from '@/components/primitives/text';
import type { StaffRow } from '@/data/contract';
import { stamp } from '@/data/ombor';
import { deletedPhoneOwner, type StaffRemoval } from '@/data/staff-removal';
import { roleLabel, useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';
import { usePlain } from '@/theme/plain';

/** Tier 3: «Xodimlar» / «Oʻchirilganlar (N)» chips over the staff list; nothing on a kassa without soft delete. */
export function StaffViewChips({ removal }: { removal: StaffRemoval }) {
  const { t } = useT();
  const plain = usePlain();
  // Plain mode: no button to an empty page. It comes with the first deleted person.
  if (!removal.supported || (plain && removal.deleted.length === 0 && removal.view === 'current')) return null;
  return (
    <ChipRow>
      <Chip label={t('staff.viewCurrent')} selected={removal.view === 'current'} onPress={() => removal.setView('current')} />
      <Chip
        label={t('staff.viewDeleted', { n: removal.deleted.length })}
        icon="block"
        selected={removal.view === 'deleted'}
        onPress={() => removal.setView('deleted')}
      />
    </ChipRow>
  );
}

/** Tier 3: «Oʻchirilganlar» — who was deleted and when, each with «Qayta tiklash» for those below the viewer. */
export function DeletedStaffList({ removal }: { removal: StaffRemoval }) {
  const { t } = useT();
  if (removal.view !== 'deleted') return null;
  return (
    <>
      {removal.deletedError ? <Banner tone="danger" message={messageOf(removal.deletedError, t)} /> : null}
      {removal.deleted.length === 0 && !removal.deletedError ? <EmptyState icon="people" message={t('staff.deletedNone')} /> : null}
      {removal.deleted.map((row) => (
        <Card key={row.id} accessibilityLabel={row.name}>
          <Text variant="headline" strike>
            {row.name}
          </Text>
          <Text variant="footnote" tone="muted">
            {[roleLabel(t, row.role), t('staff.deletedAt', { at: stamp(row.deleted_at) })].join(' · ')}
          </Text>
          {removal.mayRemove(row) ? (
            <Button title={t('staff.restore')} icon="person" variant="secondary" size="sm" onPress={() => removal.ask(row, 'restore')} />
          ) : null}
        </Card>
      ))}
    </>
  );
}

/** Tier 3: «Oʻchirish» at the bottom of the edit sheet, only for someone the viewer may remove (never themself). */
export function StaffDeleteButton({ id, rows, removal }: { id: string | null | undefined; rows: readonly StaffRow[] | undefined; removal: StaffRemoval }) {
  const { t } = useT();
  const row = id ? rows?.find((r) => r.id === id) : undefined;
  if (!removal.supported || !row || !removal.mayRemove(row)) return null;
  return <Button title={t('staff.delete')} icon="block" variant="destructive" block onPress={() => removal.ask(row, 'delete')} />;
}

/**
 * Tier 3: under a refused save — the typed number is a deleted person's (409 `phone_deleted_staff`); when the kassa
 * named them (the viewer may restore them), offer «Qayta tiklash» for that person.
 */
export function PhoneClashRestore({ error, removal }: { error: unknown; removal: StaffRemoval }) {
  const { t } = useT();
  const id = deletedPhoneOwner(error);
  const row = id ? removal.deleted.find((r) => r.id === id) : undefined;
  if (!row || !removal.mayRemove(row)) return null;
  return <Button title={t('staff.restoreWho', { name: row.name })} icon="person" variant="secondary" block onPress={() => removal.ask(row, 'restore')} />;
}

/** Tier 3: the confirmation for both actions; says what happens (signed out at once / the same PIN comes back). */
export function StaffRemovalSheet({ removal }: { removal: StaffRemoval }) {
  const { t } = useT();
  const asking = removal.asking;
  const deleting = asking?.action === 'delete';
  return (
    <Sheet
      visible={asking !== null}
      title={t(deleting ? 'staff.deleteTitle' : 'staff.restoreTitle', { name: asking?.row.name ?? '' })}
      onClose={removal.cancel}
      footer={
        <Button
          title={t(deleting ? 'staff.delete' : 'staff.restore')}
          icon={deleting ? 'block' : 'person'}
          variant={deleting ? 'destructive' : 'primary'}
          block
          loading={removal.busy}
          onPress={removal.confirm}
        />
      }
    >
      {removal.error ? <Banner tone="danger" message={messageOf(removal.error, t)} /> : null}
      <Text variant="body">{t(deleting ? 'staff.deleteText' : 'staff.restoreText')}</Text>
    </Sheet>
  );
}

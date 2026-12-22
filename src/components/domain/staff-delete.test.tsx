import { fireEvent, render, screen } from '@testing-library/react-native';

import type { DeletedStaffRow, StaffRow } from '@/data/contract';
import { ApiError } from '@/data/http';
import type { StaffRemoval } from '@/data/staff-removal';
import { I18nProvider, translate } from '@/i18n';

import { DeletedStaffList, PhoneClashRestore, StaffDeleteButton, StaffViewChips } from './staff-delete';

/**
 * The Xodimlar pieces of staff soft delete: nothing at all on a kassa without it, «Qayta tiklash» only on people the
 * viewer outranks, «Oʻchirish» only on someone the viewer may remove, and the restore offer under a deleted number.
 */
const uz = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) => translate('uz', key, params);
const row = (id: string, extra: Partial<StaffRow> = {}): StaffRow => ({ id, name: id, role: 'waiter', station: null, active: true, telegram: false, ...extra });
const gone = (id: string): DeletedStaffRow => ({ ...row(id, { active: false }), deleted_at: '2026-12-20T10:05:00Z' });

function removal(extra: Partial<StaffRemoval> = {}): StaffRemoval {
  return {
    supported: true,
    view: 'current',
    setView: jest.fn(),
    deleted: [],
    deletedError: null,
    asking: null,
    ask: jest.fn(),
    cancel: jest.fn(),
    confirm: jest.fn(),
    busy: false,
    error: null,
    mayRemove: (r: StaffRow) => r.id !== 'boss',
    ...extra,
  } as StaffRemoval;
}
const show = (node: React.ReactElement) => render(<I18nProvider>{node}</I18nProvider>);

describe('staff soft delete on the Xodimlar screen', () => {
  it('shows nothing on an older kassa (no health `staff_delete`)', async () => {
    const r = removal({ supported: false });
    await show(
      <>
        <StaffViewChips removal={r} />
        <StaffDeleteButton id="vali" rows={[row('vali')]} removal={r} />
      </>,
    );
    expect(screen.queryByText(uz('staff.viewCurrent'))).toBeNull();
    expect(screen.queryByText(uz('staff.delete'))).toBeNull();
  });

  it('counts the deleted on their chip and switches the view', async () => {
    const r = removal({ deleted: [gone('vali'), gone('ali')] });
    await show(<StaffViewChips removal={r} />);
    fireEvent.press(screen.getByText(uz('staff.viewDeleted', { n: 2 })));
    expect(r.setView).toHaveBeenCalledWith('deleted');
  });

  it('offers «Qayta tiklash» only on people the viewer outranks', async () => {
    const r = removal({ view: 'deleted', deleted: [gone('vali'), gone('boss')] });
    await show(<DeletedStaffList removal={r} />);
    expect(screen.getAllByText(uz('staff.restore'))).toHaveLength(1);
    fireEvent.press(screen.getByText(uz('staff.restore')));
    expect(r.ask).toHaveBeenCalledWith(expect.objectContaining({ id: 'vali' }), 'restore');
  });

  it('offers «Oʻchirish» in the edit sheet only for someone the viewer may remove', async () => {
    const r = removal();
    await show(<StaffDeleteButton id="boss" rows={[row('boss', { role: 'admin' })]} removal={r} />);
    expect(screen.queryByText(uz('staff.delete'))).toBeNull();
    await show(<StaffDeleteButton id="vali" rows={[row('vali')]} removal={r} />);
    fireEvent.press(screen.getByText(uz('staff.delete')));
    expect(r.ask).toHaveBeenCalledWith(expect.objectContaining({ id: 'vali' }), 'delete');
  });

  it('turns a deleted person\'s number into a restore offer for that person', async () => {
    const r = removal({ deleted: [gone('vali')] });
    const clash = new ApiError(409, { error: { code: 'phone_deleted_staff', message: 'Bu raqam oʻchirilgan xodimda — tiklaysizmi?' }, staff_id: 'vali' });
    await show(<PhoneClashRestore error={clash} removal={r} />);
    fireEvent.press(screen.getByText(uz('staff.restoreWho', { name: 'vali' })));
    expect(r.ask).toHaveBeenCalledWith(expect.objectContaining({ id: 'vali' }), 'restore');
  });
});

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { keys } from './api';
import type { Staff, StaffRow } from './contract';
import { isApiError } from './http';
import { useSession } from './session';
import { manageableRoles } from './staff';
import { useRoleLadder, useStaffDelete } from './version';

/**
 * Staff soft delete (owner 2026-12-20: «ofitsiant ketgandan keyin toʻliq oʻchirib yuborish boʻlmaydi»; «menejer
 * oʻchirsa, u odam darhol programmadan chiqib ketsin»). The kassa keeps the person (history keeps the name), switches
 * them off and ends their sessions; «Oʻchirilganlar» lists them until «Qayta tiklash».
 */
export type StaffView = 'current' | 'deleted';

/**
 * The Xodimlar list for a view: «Xodimlar» = everyone not deleted, working people first, then by name; «Oʻchirilganlar»
 * comes from its own request, so the main list shows nothing there. A row with `deleted_at` never shows as current.
 */
export function visibleStaff(rows: readonly StaffRow[], view: StaffView): StaffRow[] {
  if (view === 'deleted') return [];
  return rows
    .filter((row) => !('deleted_at' in row && row.deleted_at))
    .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
}

/**
 * Who may delete or restore a person: the same ladder as editing (`manageableRoles`: only roles below the actor), never
 * oneself, never a cloud identity (biznes egasi, super admin: they leave in the cloud). The kassa checks it too (403).
 */
export function mayRemove(me: Staff | null, row: Pick<StaffRow, 'id' | 'role' | 'cloud_role'>, ladder = 1): boolean {
  if (!me || row.id === me.id || row.cloud_role) return false;
  return manageableRoles(me, ladder).includes(row.role);
}

/**
 * 409 `phone_deleted_staff` on a save: the typed number belongs to a deleted person. The kassa sends their id only to
 * someone who may restore them → that id (the screen offers «Qayta tiklash»); otherwise null (just the message).
 */
export function deletedPhoneOwner(error: unknown): string | null {
  if (!isApiError(error, 'phone_deleted_staff') || error.status !== 409) return null;
  const id = error.body?.staff_id;
  return typeof id === 'string' && id !== '' ? id : null;
}

export type RemovalAsk = { row: StaffRow; action: 'delete' | 'restore' };

/**
 * The screen's delete / restore state: the deleted list (fetched only where the kassa has the feature), the pending
 * confirmation, one mutation for both actions. `onAsk` runs when a confirmation opens (the edit sheet closes first, so
 * two sheets never stack).
 */
export function useStaffRemoval(me: Staff | null, enabled: boolean, onAsk: () => void) {
  const { api } = useSession();
  const queryClient = useQueryClient();
  const supported = useStaffDelete() === true;
  const ladder = useRoleLadder();
  const [view, setView] = useState<StaffView>('current');
  const [asking, setAsking] = useState<RemovalAsk | null>(null);
  const deleted = useQuery({ queryKey: keys.deletedStaff, queryFn: api.deletedStaff, retry: false, enabled: enabled && supported });
  const run = useMutation({
    mutationFn: ({ row, action }: RemovalAsk) => (action === 'delete' ? api.deleteStaff(row.id) : api.restoreStaff(row.id)),
    // Only the confirmation this request belongs to closes (another may have been opened meanwhile).
    onSuccess: (_, asked) => setAsking((open) => (open?.row.id === asked.row.id ? null : open)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.staff }),
  });
  const ask = (row: StaffRow, action: RemovalAsk['action']) => {
    run.reset();
    onAsk();
    setAsking({ row, action });
  };
  return {
    supported,
    view: supported ? view : ('current' as StaffView),
    setView,
    deleted: deleted.data?.staff ?? [],
    deletedError: deleted.error,
    asking,
    ask,
    cancel: () => setAsking(null),
    confirm: () => asking && run.mutate(asking),
    busy: run.isPending,
    error: run.error,
    mayRemove: (row: StaffRow) => mayRemove(me, row, ladder),
  };
}

export type StaffRemoval = ReturnType<typeof useStaffRemoval>;

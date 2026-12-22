import type { Table, TablesResponse } from './contract';

/**
 * KULRANG (camera 84ca82f, PM 2026-12-20): the camera says a staff member sits at this guest table. The kassa sends
 * `camera` only while the camera's list is fresh, so a stopped camera never leaves a table grey. Any other state word
 * is not shown (the phone only knows `xodim`).
 */
export const staffSeated = (table: Pick<Table, 'camera'>): boolean => table.camera === 'xodim';

/** How often the floor is re-read while the camera marks any table: the kassa drops a silent camera's marks after 180 s. */
export const CAMERA_REFRESH_MS = 60_000;

/**
 * The kassa wakes the phones only when the camera's list changes, never when it goes stale: a camera that stops (engine
 * restart, cable) would leave a table grey for good. So re-read the floor every minute while any table carries a
 * `camera` key; none (Namuna, or every mark cleared) = no polling.
 */
export const cameraRefresh = (data: TablesResponse | undefined): number | false =>
  data?.zones.some((zone) => zone.tables.some((table) => table.camera !== undefined)) ? CAMERA_REFRESH_MS : false;

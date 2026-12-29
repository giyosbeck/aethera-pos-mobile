import type { Table, TablesResponse, Zone } from './contract';

/**
 * KULRANG (camera 84ca82f, PM 2026-12-20): the camera says a staff member sits at this guest table. The kassa sends
 * `camera` only while the camera's list is fresh, so a stopped camera never leaves a table grey. A state word the phone
 * does not know (it knows `xodim` and the two of `guestsWaiting`) is not shown.
 */
export const staffSeated = (table: Pick<Table, 'camera'>): boolean => table.camera === 'xodim';

/**
 * Guests sit at the table and no waiter came yet (camera, PM 2026-12-26): `kutmoqda`, and `kechikdi` once the time limit
 * has passed. The camera takes the word away when a waiter comes or the guests leave. A bill is a waiter who came, even
 * where the camera missed them.
 */
export const guestsWaiting = (table: Pick<Table, 'camera' | 'open_order'>): 'waiting' | 'late' | null => {
  if (table.open_order) return null;
  return table.camera === 'kechikdi' ? 'late' : table.camera === 'kutmoqda' ? 'waiting' : null;
};

/** The halls from top to bottom, as the kassa orders them. */
export const inOrder = (zones: Zone[]): Zone[] => zones.slice().sort((a, b) => a.sort - b.sort);

/**
 * The hall to say beside a table's name, where the name alone does not tell which table it is: each hall of Namuna counts
 * from 1, so a waiter had two «2-stol» orders (owner's recording 2026-12-29). Null when no other hall has that name.
 */
export const hallToTell = (data: TablesResponse | undefined, tableId: string): string | null => {
  const zones = data?.zones ?? [];
  const hall = zones.find((zone) => zone.tables.some((table) => table.id === tableId));
  const name = hall?.tables.find((table) => table.id === tableId)?.name;
  const shared = zones.some((zone) => zone.id !== hall?.id && zone.tables.some((table) => table.name === name));
  return hall && shared ? hall.name : null;
};

/** The tables whose guests wait: the late ones first, then as they stand in the halls. */
export const waitingTables = (zones: Zone[]): Table[] => {
  const tables = inOrder(zones).flatMap((zone) => zone.tables);
  return [...tables.filter((table) => guestsWaiting(table) === 'late'), ...tables.filter((table) => guestsWaiting(table) === 'waiting')];
};

/** How often the floor is re-read while the camera marks any table: the kassa drops a silent camera's marks after 180 s. */
export const CAMERA_REFRESH_MS = 60_000;

/**
 * The kassa wakes the phones only when the camera's list changes, never when it goes stale: a camera that stops (engine
 * restart, cable) would leave a table grey for good. So re-read the floor every minute while any table carries a
 * `camera` key; none (Namuna, or every mark cleared) = no polling.
 */
export const cameraRefresh = (data: TablesResponse | undefined): number | false =>
  data?.zones.some((zone) => zone.tables.some((table) => table.camera !== undefined)) ? CAMERA_REFRESH_MS : false;

/** «Stol 14-1» fits a tile's one line in smaller letters; «Stol 106-107» and «Stol raqamsiz 13-kamera» need several. */
const ONE_LINE_NAME = 9;
export const isLongName = (name: string): boolean => name.length > ONE_LINE_NAME;

/**
 * The screen width from which three tiles in a row leave the longest word («raqamsiz», 85 pt in the iPhone's bold 20) a
 * margin of 9 pt: other phones have other letters.
 */
const THREE_TILES_WIDTH = 400;

/**
 * Two tiles in a row instead of three: where a table has a long name, on a narrow phone or with the phone's text made
 * larger. Three would break a word or a number in the middle («Stol 106-1 / 07»).
 */
export const wideTiles = (data: TablesResponse | undefined, width: number, fontScale: number): boolean =>
  width / fontScale < THREE_TILES_WIDTH && Boolean(data?.zones.some((zone) => zone.tables.some((table) => isLongName(table.name))));

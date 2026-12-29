import type { Category, Menu, MenuItem } from './contract';

/** Lowercase and fold the Uzbek ʻ/ʼ/'/` variants so "qoʻy", "qo'y" and "qoy" all match. */
export const fold = (text: string) => text.toLowerCase().replace(/[ʻʼ'‘’`]/g, '');

/** Orderable dishes plus stop-listed ones (shown greyed), of one category (or all), matching the search in Uzbek or Russian. */
export function filterMenu(categories: Category[], categoryId: string | null, query: string): MenuItem[] {
  const q = fold(query.trim());
  return categories
    .filter((c) => categoryId === null || c.id === categoryId)
    .flatMap((c) => c.items)
    .filter((item) => (item.active || item.stopped === true) && item.portions.length > 0)
    .filter((item) => q === '' || fold(item.name_uz).includes(q) || fold(item.name_ru).includes(q));
}

/** Sold-out dishes after the ones that can be ordered, each group in the menu's own order: still found, never in the way. */
export const soldOutLast = (items: readonly MenuItem[]): MenuItem[] => [
  ...items.filter((item) => item.stopped !== true),
  ...items.filter((item) => item.stopped === true),
];

/** The kassa answered, and no dish can be shown (its menu is not entered yet). Not known yet, or no answer = false. */
export const isMenuEmpty = (menu: Menu | undefined) => menu !== undefined && filterMenu(menu.categories, null, '').length === 0;

/** Kassa 0.1.3+ sends `stopped` on every dish; 0.1.2 has no stop-list (no field, no endpoint). */
export const hasStopList = (menu: Menu) => menu.categories.some((c) => c.items.some((i) => typeof i.stopped === 'boolean'));

/**
 * A menu device's sections: categories in the kassa's order, each with the dishes a waiter would see (orderable and
 * sold-out; switched-off and portion-less ones hidden), empty categories left out.
 */
export function boardCategories(categories: Category[]): Category[] {
  return categories
    .slice()
    .sort((a, b) => a.sort - b.sort)
    .map((c) => ({ ...c, items: filterMenu([c], null, '') }))
    .filter((c) => c.items.length > 0);
}

/**
 * A menu device's layout by window width (points). Below `WIDE_BOARD_MIN` (a phone held upright): one column under
 * category chips. From it on (a tablet upright, a phone on its side): 2–4 columns in the kitchen's type sizes. From
 * `RAIL_BOARD_MIN` on (a 10" tablet on its side) the categories move to a side rail; on an upright tablet a rail would
 * squeeze two columns until the prices wrap, so the chips stay on top there.
 */
export const WIDE_BOARD_MIN = 700;
export const RAIL_BOARD_MIN = 1000;

/** Columns and rail for a width (`rail`: the rail's width, `card`: a dish card's least width). */
export function boardLayout(width: number, rail: number, card: number): { columns: number; rail: boolean } {
  if (width < WIDE_BOARD_MIN) return { columns: 1, rail: false };
  const withRail = width >= RAIL_BOARD_MIN;
  const room = withRail ? width - rail : width;
  return { columns: Math.min(4, Math.max(2, Math.floor(room / card))), rail: withRail };
}

/** Dishes dealt into `n` columns left to right (dish i → column i mod n): each column keeps its cards' own heights. */
export function dealColumns<T>(items: readonly T[], n: number): T[][] {
  return Array.from({ length: n }, (_, column) => items.filter((_, i) => i % n === column));
}

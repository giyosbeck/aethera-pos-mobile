/**
 * Demo menu device (kassa 0.1.17, pairing `kind: "menu"`): which dishes have a photo, and what such a device may do.
 * Erasable TypeScript only (Node runs it too).
 */
type Fail = (status: number, code: string, message: string) => never;

/**
 * Dishes with a demo photo: the files are assets/demo-menu/<id>.jpg — the app shows them from its bundle
 * (src/data/menu-photo.ts), scripts/mock-server.mjs serves them at the path below. The rest have none.
 */
export const DEMO_PHOTO_IDS: readonly string[] = [
  'mi-shorva',
  'mi-lagmon',
  'mi-osh',
  'mi-qozon-kabob',
  'mi-manti',
  'mi-jigar',
  'mi-qiyma',
  'mi-tovuq',
  'mi-qoy-kabob',
  'mi-tandir-gosht',
  'mi-achchiq',
  'mi-sezar',
];

export const demoImage = (id: string): string | null =>
  DEMO_PHOTO_IDS.includes(id) ? `/v1/menu/items/${encodeURIComponent(id)}/image?v=demo2` : null;

/**
 * A menu device's `X-Device` reads the menu and nothing else (its photos are served outside the engine): every other
 * route — health and pairing too — is 403 `device_kind`, checked before routing, like the kassa.
 */
export function menuDeviceOnly(key: string, fail: Fail): void {
  if (key !== 'GET /v1/menu') fail(403, 'device_kind', 'Menyu qurilmasi faqat menyuni koʻradi');
}

import type { ImageSourcePropType } from 'react-native';

import { baseUrlOf } from './connect-link';
import { endpointOf } from './endpoint';
import type { Menu, MenuItem } from './contract';
import type { Saved } from './session-store';

/**
 * The in-app demo's dish photos, by dish id: Namuna's own photos (their pack, white margin trimmed, ≤ 480 px). The
 * demo engine sends their kassa-style paths (it cannot load pictures: Node runs it too); scripts/mock-server.mjs serves
 * the same files at those paths. Dishes without one (samsa, mastava, drinks…) show the card without a photo, as a kassa
 * dish without a photo does.
 */
const DEMO_PHOTOS: Record<string, ImageSourcePropType> = {
  'mi-shorva': require('../../assets/demo-menu/mi-shorva.jpg'),
  'mi-lagmon': require('../../assets/demo-menu/mi-lagmon.jpg'),
  'mi-osh': require('../../assets/demo-menu/mi-osh.jpg'),
  'mi-qozon-kabob': require('../../assets/demo-menu/mi-qozon-kabob.jpg'),
  'mi-manti': require('../../assets/demo-menu/mi-manti.jpg'),
  'mi-jigar': require('../../assets/demo-menu/mi-jigar.jpg'),
  'mi-qiyma': require('../../assets/demo-menu/mi-qiyma.jpg'),
  'mi-tovuq': require('../../assets/demo-menu/mi-tovuq.jpg'),
  'mi-qoy-kabob': require('../../assets/demo-menu/mi-qoy-kabob.jpg'),
  'mi-tandir-gosht': require('../../assets/demo-menu/mi-tandir-gosht.jpg'),
  'mi-achchiq': require('../../assets/demo-menu/mi-achchiq.jpg'),
  'mi-sezar': require('../../assets/demo-menu/mi-sezar.jpg'),
};

/** The relay's photo route (contract allowlist `/v1/menu/items/ID/image`), with only `?v=<ver>` (contract [14:16]); no dots, no `%`. */
const REMOTE_PHOTO = /^\/v1\/menu\/items\/[\w-]{1,64}\/image(\?v=[\w-]{1,64})?$/;

/**
 * Where a dish's photo comes from (kassa 0.1.17), null = no photo (the text card). Only a path on the paired kassa is
 * used, fetched with this device's headers — `X-Device`, plus the staff token when someone is signed in (a menu device
 * has none: its `X-Device` alone reads the photos); a full URL would carry them to another host, so it counts as no photo. The `?v=` in the path changes with the photo,
 * so the image cache keyed by the URL never shows an old one.
 */
export function photoSource(
  item: Pick<MenuItem, 'id' | 'image'>,
  saved: Pick<Saved, 'demo' | 'server' | 'deviceToken' | 'staffToken'> & Partial<Pick<Saved, 'remote'>>,
): ImageSourcePropType | null {
  const path = item.image;
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) return null;
  if (saved.demo) return DEMO_PHOTOS[item.id] ?? null;
  // Remote (pos-cloud): the same kassa path through the relay, with the cloud session's two headers — only the photo
  // route itself, so a path the kassa sends (`/../../logout`) can never steer the cloud token to another cloud route.
  const endpoint = endpointOf({ demo: false, server: saved.server, remote: saved.remote ?? null });
  if (endpoint.kind === 'remote') {
    return REMOTE_PHOTO.test(path) ? { uri: `${endpoint.base}${path}`, headers: endpoint.headers } : null;
  }
  if (!saved.server) return null;
  return {
    uri: `${baseUrlOf(saved.server)}${path}`,
    headers: {
      ...(saved.deviceToken ? { 'X-Device': saved.deviceToken } : {}),
      ...(saved.staffToken ? { Authorization: `Bearer ${saved.staffToken}` } : {}),
    },
  };
}

/**
 * Every dish's photo source by dish id, built once per menu: a list row looks its photo up by id (the bill's dishes
 * carry only `menu_item_id`), and gets the same source object on every render, so the picture is not set again each
 * time the screen re-renders. A dish not on the menu, or a kassa without photos (no `image`), → null.
 */
export function menuPhotos(
  menu: Menu | undefined,
  saved: Pick<Saved, 'demo' | 'server' | 'deviceToken' | 'staffToken'> & Partial<Pick<Saved, 'remote'>>,
): (menuItemId: string) => ImageSourcePropType | null {
  const byId = new Map(
    (menu?.categories.flatMap((c) => c.items) ?? []).flatMap((item) => {
      const source = photoSource(item, saved);
      return source ? [[item.id, source] as const] : [];
    }),
  );
  return (menuItemId) => byId.get(menuItemId) ?? null;
}

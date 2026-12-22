import * as SecureStore from 'expo-secure-store';

import type { Category, Menu, MenuItem } from './contract';
import { createEngine, DEMO_PAIRING_CODE } from './demo/engine';
import { DEMO_PHOTO_IDS, demoImage } from './demo/menu-board';
import { boardCategories, boardLayout, dealColumns, RAIL_BOARD_MIN, WIDE_BOARD_MIN } from './menu';
import { menuPhotos, photoSource } from './menu-photo';
import { allowedSegments, routeFor } from './route';
import { EMPTY, loadSaved } from './session-store';
import { kassaAtLeast, MENU_DEVICE_SINCE } from './version';

const paired = { ...EMPTY, server: { host: '192.168.1.10', port: 7070 }, deviceToken: 'dev-1' };
const menuDevice = { ...paired, menu: true };

describe('menu device routing (kassa 0.1.17, pairing kind "menu")', () => {
  it('goes straight to the menu after pairing: no PIN pad, it has no staff login at all', () => {
    expect(routeFor(menuDevice)).toBe('menu');
    expect(routeFor({ ...menuDevice, demo: true, server: null })).toBe('menu');
    // The same kassa and token paired as staff still asks for a PIN.
    expect(routeFor(paired)).toBe('login');
  });
  it('drops back to the code screen once the pairing is gone (kassa «Uzish» → 401 device_unknown)', () => {
    expect(routeFor({ ...menuDevice, deviceToken: null })).toBe('connect');
  });
  it('reaches only its menu: every other screen would ask the kassa for what this device may not read (403)', () => {
    expect(allowedSegments('menu')).toEqual(['menu']);
    expect(allowedSegments('waiter')).not.toContain('menu');
  });
  it('keeps a phone signed in by OTA 6 (its saved session has no `menu` key) where it was when OTA 7 lands', async () => {
    // Written by the OTA 6 JS: every phone on site has one of these. A shape check that refused it would drop them
    // all to the code screen; reading it as a menu device would hide the waiter's screen.
    const legacy = {
      server: { host: '192.168.1.10', port: 7070 }, demo: false, restaurant: 'Namuna', deviceToken: 'dev-1',
      staffToken: 'stk-1', expiresAt: null, staff: { id: 'stf-1', name: 'Ali', role: 'waiter' }, mode: 'waiter',
      kitchenStations: null,
    };
    await SecureStore.setItemAsync('aethera-pos.session.v1', JSON.stringify(legacy));
    const saved = await loadSaved();
    expect(saved.menu).toBe(false);
    expect(routeFor(saved)).toBe('waiter');
    await SecureStore.setItemAsync('aethera-pos.session.v1', JSON.stringify({ ...legacy, staffToken: null, staff: null }));
    expect(routeFor(await loadSaved())).toBe('login');
  });
  it('needs kassa 0.1.17 (an older one refuses the kind); the demo has it', () => {
    expect(kassaAtLeast('0.1.16', MENU_DEVICE_SINCE)).toBe(false);
    expect(kassaAtLeast('0.1.17', MENU_DEVICE_SINCE)).toBe(true);
    expect(kassaAtLeast('0.1.0-demo', MENU_DEVICE_SINCE)).toBe(true);
  });
});

const dish = (id: string, patch: Partial<MenuItem> = {}): MenuItem => ({
  id, name_uz: id, name_ru: id, station: 'oshxona', target_min: 20, active: true, stopped: false,
  portions: [{ id: `${id}-p1`, label: '1 porsiya', price: 30000 }], ...patch,
});

describe('the menu board', () => {
  it('shows categories in the kassa order with what a waiter sees: sold-out greyed, switched-off and empty gone', () => {
    const categories: Category[] = [
      { id: 'drinks', name_uz: 'Ichimliklar', name_ru: 'Напитки', sort: 3, items: [dish('choy')] },
      { id: 'off', name_uz: 'Oʻchirilgan', name_ru: 'Выкл', sort: 1, items: [dish('x', { active: false })] },
      { id: 'hot', name_uz: 'Issiq', name_ru: 'Горячее', sort: 2, items: [dish('osh'), dish('sold', { active: false, stopped: true }), dish('noprice', { portions: [] })] },
    ];
    const board = boardCategories(categories);
    expect(board.map((c) => c.id)).toEqual(['hot', 'drinks']);
    expect(board[0]!.items.map((i) => i.id)).toEqual(['osh', 'sold']);
  });
});

describe('menu device layout by width (tablet first)', () => {
  const rail = 260;
  const card = 320;
  it('keeps a phone held upright at one column under chips', () => {
    expect(boardLayout(360, rail, card)).toEqual({ columns: 1, rail: false });
    expect(boardLayout(WIDE_BOARD_MIN - 1, rail, card)).toEqual({ columns: 1, rail: false });
  });
  it('gives an upright 10" tablet two roomy columns under chips (a rail would squeeze them until prices wrap)', () => {
    expect(boardLayout(800, rail, card)).toEqual({ columns: 2, rail: false });
    expect(boardLayout(RAIL_BOARD_MIN - 1, rail, card)).toEqual({ columns: 3, rail: false });
  });
  it('moves the categories to a side rail on a tablet on its side, with 3 columns, never more than 4 however wide', () => {
    expect(boardLayout(1280, rail, card)).toEqual({ columns: 3, rail: true });
    expect(boardLayout(2560, rail, card)).toEqual({ columns: 4, rail: true });
    // Just past the lines there are always at least two columns.
    expect(boardLayout(WIDE_BOARD_MIN, rail, card).columns).toBe(2);
    expect(boardLayout(RAIL_BOARD_MIN, rail, card).columns).toBe(2);
  });
  it('deals dishes left to right in the kassa order, so reading across a row follows the menu', () => {
    expect(dealColumns(['a', 'b', 'c', 'd', 'e'], 2)).toEqual([['a', 'c', 'e'], ['b', 'd']]);
    expect(dealColumns(['a'], 3)).toEqual([['a'], [], []]);
    expect(dealColumns(['a', 'b'], 1)).toEqual([['a', 'b']]);
  });
});

describe('dish photos', () => {
  const lan = { demo: false, server: paired.server, deviceToken: 'dev-1', staffToken: 'tok-1' };
  it('loads a kassa path from the paired kassa with the device and staff headers (a token works only with its device)', () => {
    expect(photoSource({ id: 'mi-osh', image: '/v1/menu/items/mi-osh/image?v=ab12' }, lan)).toEqual({
      uri: 'http://192.168.1.10:7070/v1/menu/items/mi-osh/image?v=ab12',
      headers: { 'X-Device': 'dev-1', Authorization: 'Bearer tok-1' },
    });
  });
  it('sends a menu device\'s X-Device alone: it has no staff token, and the kassa reads the photo with just that', () => {
    expect(photoSource({ id: 'mi-osh', image: '/v1/menu/items/mi-osh/image?v=ab12' }, { ...lan, staffToken: null })).toEqual({
      uri: 'http://192.168.1.10:7070/v1/menu/items/mi-osh/image?v=ab12',
      headers: { 'X-Device': 'dev-1' },
    });
  });
  it('shows no photo for null, an absent field (older kassa) or anything but a kassa path — the token never leaves the kassa', () => {
    expect(photoSource({ id: 'a', image: null }, lan)).toBeNull();
    expect(photoSource({ id: 'a' }, lan)).toBeNull();
    expect(photoSource({ id: 'a', image: 'http://evil.example/x.jpg' }, lan)).toBeNull();
    expect(photoSource({ id: 'a', image: '//evil.example/x.jpg' }, lan)).toBeNull();
  });
  it('takes the demo photos from the app itself (there is no kassa to ask)', () => {
    const demo = { demo: true, server: null, deviceToken: 'd', staffToken: 't' };
    const osh = photoSource({ id: 'mi-osh', image: '/v1/menu/items/mi-osh/image?v=demo1' }, demo);
    expect(osh).not.toBeNull();
    expect(osh).not.toHaveProperty('uri', expect.stringMatching(/^http/));
    expect(photoSource({ id: 'mi-unknown', image: '/v1/menu/items/mi-unknown/image?v=demo1' }, demo)).toBeNull();
  });
});

describe('demo menu device', () => {
  const call = (engine: ReturnType<typeof createEngine>, method: 'GET' | 'POST', path: string, headers: Record<string, string>, body?: unknown) =>
    engine.handle({ method, path, headers, body });
  it('pairs with kind "menu", reads the menu with its X-Device alone (some photos, some not) and is refused everything else', () => {
    const engine = createEngine();
    const pair = call(engine, 'POST', '/v1/devices/pair', {}, { code: DEMO_PAIRING_CODE, name: 'Menyu', kind: 'menu' });
    expect(pair.status).toBe(200);
    const headers = { 'x-device': (pair.body as { device_token: string }).device_token };
    const menu = call(engine, 'GET', '/v1/menu', headers);
    expect(menu.status).toBe(200);
    const items = (menu.body as { categories: Category[] }).categories.flatMap((c) => c.items);
    // Some dishes with a photo and some without, so both cards show in the demo.
    expect(items.some((i) => typeof i.image === 'string')).toBe(true);
    expect(items.some((i) => i.image === null)).toBe(true);
    // Like the kassa: checked before routing, so health, pairing, the PIN and unknown paths are refused too.
    for (const [method, path] of [['GET', '/v1/tables'], ['GET', '/v1/changes?since=0'], ['GET', '/v1/health'], ['POST', '/v1/auth/pin'], ['POST', '/v1/devices/pair'], ['GET', '/v1/nowhere']] as const) {
      expect(call(engine, method, path, headers, {})).toMatchObject({ status: 403, body: { error: { code: 'device_kind' } } });
    }
  });
  it('keeps the staff path as it was: a phone pairing still needs a PIN for the menu', () => {
    const engine = createEngine();
    const pair = call(engine, 'POST', '/v1/devices/pair', {}, { code: DEMO_PAIRING_CODE, name: 'Telefon', kind: 'phone' });
    const headers = { 'x-device': (pair.body as { device_token: string }).device_token };
    expect(call(engine, 'GET', '/v1/menu', headers).status).toBe(401);
  });
});

describe('dish photos in the waiter lists (OTA 8)', () => {
  const staff = { ...paired, staffToken: 'stk-1' };
  const menuOf = (...items: MenuItem[]): Menu => ({
    version: 1,
    categories: [{ id: 'c1', name_uz: 'Taomlar', name_ru: 'Блюда', sort: 1, items }] as Category[],
  });

  it('gives a dish its photo by id with the staff headers, the same object on every look-up', () => {
    const photoOf = menuPhotos(menuOf(dish('osh', { image: '/v1/menu/items/osh/image?v=1' })), staff);
    // A row re-renders often (cart count, search): the same source object means the picture is not set again.
    expect(photoOf('osh')).toBe(photoOf('osh'));
    expect(photoOf('osh')).toEqual({
      uri: 'http://192.168.1.10:7070/v1/menu/items/osh/image?v=1',
      headers: { 'X-Device': 'dev-1', Authorization: 'Bearer stk-1' },
    });
  });

  it('is quiet when there is nothing to show: no photo, a bill dish no longer on the menu, an older kassa, no menu yet', () => {
    const photoOf = menuPhotos(menuOf(dish('osh', { image: null }), dish('lagmon')), staff);
    expect(photoOf('osh')).toBeNull();
    expect(photoOf('lagmon')).toBeNull(); // kassa 0.1.15: no `image` field at all
    expect(photoOf('gone')).toBeNull();
    expect(menuPhotos(undefined, staff)('osh')).toBeNull();
  });

  it('shows the bundled photos in the demo (waiter demo too, not only the menu device)', () => {
    const photoOf = menuPhotos(menuOf(dish('mi-osh', { image: '/v1/menu/items/mi-osh/image?v=demo' })), { ...EMPTY, demo: true, deviceToken: 'd' });
    expect(photoOf('mi-osh')).not.toBeNull();
    expect(photoOf('mi-osh')).not.toHaveProperty('uri', expect.stringMatching(/^http/));
  });
});

describe('demo photos (Namuna pack, PM 2026-12-14)', () => {
  const demo = { demo: true, server: null, deviceToken: 'd', staffToken: 't' };

  it('every dish the demo engine marks with a photo has its picture in the app, so no demo card waits on a missing file', () => {
    expect(DEMO_PHOTO_IDS.length).toBeGreaterThanOrEqual(10);
    DEMO_PHOTO_IDS.forEach((id) => expect(photoSource({ id, image: demoImage(id) }, demo)).not.toBeNull());
  });

  it('keeps some dishes without a photo (samsa, mastava, drinks), as on the real kassa where Jizzax somsa has none', () => {
    ['mi-samsa', 'mi-mastava', 'mi-kok-choy'].forEach((id) => expect(demoImage(id)).toBeNull());
  });
});

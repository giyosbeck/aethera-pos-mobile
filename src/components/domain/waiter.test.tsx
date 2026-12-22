import { render, screen } from '@testing-library/react-native';

import type { ItemStatus, MenuItem, OrderItem, Table } from '@/data/contract';
import { I18nProvider, translate } from '@/i18n';

import { MenuItemRow, OrderItemRow, TableTile } from './waiter';

/**
 * «Olib bordim» (owner 2026-12-10): the kitchen TVs only show from kassa 0.1.13, cooks may never press «Tayyor», so the
 * waiter's tap is what takes a dish off the screen — on every dish not yet served. An older kassa refuses served from
 * new / started (409), so there it stays on ready dishes only.
 */
const item = (status: ItemStatus): OrderItem =>
  ({
    id: `i-${status}`, menu_item_id: 'm', portion_id: 'p', name_uz: 'Osh', name_ru: 'Плов', label: '1 porsiya', qty: 1,
    price: 45_000, comment: '', station: 'oshxona', status, sent_at: '2026-12-10T10:00:00Z',
  }) as OrderItem;
const served = translate('uz', 'order.served');
const row = (status: ItemStatus, serveAny: boolean) =>
  render(
    <I18nProvider>
      <OrderItemRow item={item(status)} serveAny={serveAny} onServe={() => undefined} />
    </I18nProvider>,
  );

describe('«Olib bordim» on an order line', () => {
  it.each(['new', 'started', 'ready'] as const)('kassa 0.1.13+: offered on a %s dish', async (status) => {
    await row(status, true);
    expect(screen.getByText(served)).toBeTruthy();
  });

  it.each(['new', 'started'] as const)('older kassa: not on a %s dish (it would answer 409)', async (status) => {
    await row(status, false);
    expect(screen.queryByText(served)).toBeNull();
  });

  it.each([['ready', false], ['served', true], ['void', true]] as const)('%s dish (serveAny %s)', async (status, serveAny) => {
    await row(status, serveAny);
    // Ready is always offered; a dish already served or voided never.
    expect(screen.queryByText(served) !== null).toBe(status === 'ready');
  });
});

describe('«Bekor qilish» on an order line (the screen decides who may: canVoidItem)', () => {
  const voidText = translate('uz', 'order.void');
  // Since kassa 0.1.15 a manager / the director voids a cooked dish too: the row shows what the screen allows, except a
  // dish already voided (nothing left to cancel).
  it.each([['new', true], ['started', true], ['ready', true], ['served', true], ['void', false]] as const)(
    '%s dish with onVoid: offered %s',
    async (status, offered) => {
      await render(
        <I18nProvider>
          <OrderItemRow item={item(status)} onVoid={() => undefined} />
        </I18nProvider>,
      );
      expect(screen.queryByText(voidText) !== null).toBe(offered);
    },
  );
  it('no onVoid (a waiter on a started dish, an older kassa on a cooked one): no button', async () => {
    await render(
      <I18nProvider>
        <OrderItemRow item={item('ready')} />
      </I18nProvider>,
    );
    expect(screen.queryByText(voidText)).toBeNull();
  });
});

/**
 * OTA 8 (owner 2026-12-14): the dish's photo in the waiter's menu and on the bill when the kassa has one; a dish without
 * one (or an older kassa that sends no `image`) shows no picture and no empty square.
 */
describe('dish photos in the waiter rows', () => {
  const dish: MenuItem = {
    id: 'mi-osh', name_uz: 'Osh', name_ru: 'Плов', station: 'oshxona', target_min: 20, active: true, stopped: false,
    portions: [{ id: 'p1', label: '1 porsiya', price: 45_000 }],
  };
  const photo = { uri: 'http://192.168.1.10:7070/v1/menu/items/mi-osh/image?v=1', headers: {} };
  const images = () => screen.queryAllByRole('image');

  it('a menu row shows the photo beside the name, and nothing when there is none', async () => {
    const view = await render(
      <I18nProvider>
        <MenuItemRow item={dish} photo={photo} onPress={() => undefined} />
      </I18nProvider>,
    );
    expect(images()).toHaveLength(1);
    await view.rerender(
      <I18nProvider>
        <MenuItemRow item={dish} photo={null} onPress={() => undefined} />
      </I18nProvider>,
    );
    expect(images()).toHaveLength(0);
    expect(screen.getByText('Osh')).toBeTruthy();
  });

  it('a bill line shows the photo beside the dish, and keeps its status and «Olib bordim»', async () => {
    await render(
      <I18nProvider>
        <OrderItemRow item={item('ready')} photo={photo} onServe={() => undefined} />
      </I18nProvider>,
    );
    expect(images()).toHaveLength(1);
    expect(screen.getByText(served)).toBeTruthy();
  });
});

/** KULRANG (camera, PM 2026-12-20): staff sitting at a guest table shows on the hall grid, so the manager can see it. */
describe('KULRANG on the hall grid', () => {
  const table = (camera?: string): Table => ({ id: 't', name: 'Stol 05-1', seats: 4, open_order: null, ...(camera ? { camera } : {}) });
  const tile = (t: Table) =>
    render(
      <I18nProvider>
        <TableTile table={t} mine={false} onPress={() => undefined} />
      </I18nProvider>,
    );
  const label = translate('uz', 'waiter.staffSeated');

  it('the camera’s «xodim» writes «Xodim oʻtiribdi» on the tile', async () => {
    await tile(table('xodim'));
    expect(screen.getByText(label)).toBeTruthy();
  });

  it('no camera key (Namuna) or a word the phone does not know: the tile is as before', async () => {
    await tile(table());
    expect(screen.queryByText(label)).toBeNull();
    await tile(table('tozalash'));
    expect(screen.queryByText(label)).toBeNull();
  });
});

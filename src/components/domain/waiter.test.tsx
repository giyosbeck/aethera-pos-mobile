import { render, screen, waitFor } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';

import type { ItemStatus, MenuItem, OrderItem, Table } from '@/data/contract';
import { I18nProvider, translate } from '@/i18n';
import { PLAIN_MAX_FONT_SCALE, PlainProvider } from '@/theme/plain';

import { MenuItemRow, OrderItemRow, PinPad, TableTile } from './waiter';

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

/** Guests sit and nobody came (PM 2026-12-26): among 27 tables that say «Boʻsh», this one must not say it too. */
describe('a table whose guests wait', () => {
  const table = (camera?: string, order: Table['open_order'] = null): Table => ({ id: 't', name: 'Stol 7', seats: 4, open_order: order, ...(camera ? { camera } : {}) });
  const bill = { id: 'o', total: 0, waiter_id: 'w2', waiter_name: 'Olim', opened_at: '' };
  const tile = async (t: Table, plain = true) => {
    await SecureStore.setItemAsync('aethera-pos.plain', plain ? '1' : '0');
    await render(
      <PlainProvider>
        <I18nProvider>
          <TableTile table={t} mine={false} onPress={() => undefined} />
        </I18nProvider>
      </PlainProvider>,
    );
    await waitFor(() => expect(screen.getByText('Stol 7').props.adjustsFontSizeToFit === true).toBe(plain));
  };
  const waiting = translate('uz', 'signal.waiting');

  it.each([['kutmoqda', true], ['kechikdi', true], ['kutmoqda', false], ['kechikdi', false]])('«%s» says «Mehmon kutmoqda», not «Boʻsh» (simple mode: %s)', async (word, plain) => {
    await tile(table(word), plain);
    expect(screen.getByText(waiting)).toBeTruthy();
    expect(screen.queryByText(/Boʻsh/)).toBeNull();
    expect(screen.getByRole('button').props.accessibilityLabel).toBe(`Stol 7 ${waiting}`);
  });

  it('keeps both words whole in a narrow tile at any text size: a line for each, smaller letters rather than a broken word', async () => {
    await tile(table('kutmoqda'), false);
    const label = screen.getByText(waiting).props;
    expect(label.numberOfLines).toBe(waiting.split(' ').length);
    expect(label.adjustsFontSizeToFit).toBe(true);
    expect(label.maxFontSizeMultiplier).toBe(PLAIN_MAX_FONT_SCALE);
  });

  it('a waiter opened it, or the camera says something else: as before', async () => {
    await tile(table('kechikdi', bill));
    expect(screen.queryByText(waiting)).toBeNull();
    expect(screen.getByText(translate('uz', 'waiter.busy'))).toBeTruthy();
    await screen.unmount();
    await tile(table('tozalash'));
    expect(screen.queryByText(waiting)).toBeNull();
    expect(screen.getByText(translate('uz', 'waiter.free'))).toBeTruthy();
  });
});

/**
 * Sinovʼs real names (PM 2026-12-26). On one line they ended as «Stol raqamsiz…»: the tables of two cameras looked
 * the same, and a waiter would open the wrong one.
 */
describe('a long table name on its tile', () => {
  const show = async (name: string, plain: boolean) => {
    await SecureStore.setItemAsync('aethera-pos.plain', plain ? '1' : '0');
    await render(
      <PlainProvider>
        <I18nProvider>
          <TableTile table={{ id: name, name, seats: 4, open_order: null }} mine={false} onPress={() => undefined} />
        </I18nProvider>
      </PlainProvider>,
    );
    await waitFor(() => expect(screen.getByText(name).props.adjustsFontSizeToFit === true).toBe(plain));
    return screen.getByText(name).props.numberOfLines as number | undefined;
  };

  it.each(['Stol 106-107', 'Stol 49-50 taxminiy', 'Stol raqamsiz 13-kamera'])('«%s» goes on to the next lines, a line for every word', async (name) => {
    expect(await show(name, true)).toBeGreaterThan(name.split(' ').length);
  });

  it('a short name keeps its one big line', async () => {
    expect(await show('Stol 7', true)).toBe(1);
    expect(await show('Stol 14-1', true)).toBe(1);
  });

  it('changes nothing outside plain mode (Namuna)', async () => {
    expect(await show('Stol raqamsiz 13-kamera', false)).toBe(1);
  });
});

describe('the PIN pad', () => {
  const pad = () => render(<PinPad length={4} busy={false} onDigit={() => undefined} onDelete={() => undefined} onSubmit={() => undefined} />);

  it('has three keys in a row, as on a phone: 1 2 3 / 4 5 6 / 7 8 9 / ⌫ 0 ✓ (PM 2026-12-26: it was four)', async () => {
    await pad();
    const labels = screen.getAllByRole('button').map((key) => key.props.accessibilityLabel);
    expect(labels).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', 'delete', '0', 'OK']);
    // Each row is a box of its own: the width of the phone can never put a fourth key into it.
    const rowOf = (label: string) => screen.getByLabelText(label).parent;
    for (const row of [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['delete', '0', 'OK']]) {
      expect(new Set(row.map(rowOf)).size).toBe(1);
      expect(rowOf(row[0]!)?.children).toHaveLength(3);
    }
  });

  it('keeps a digit inside its key at the largest text of the phone', async () => {
    await pad();
    expect(screen.getByText('5').props.maxFontSizeMultiplier).toBe(PLAIN_MAX_FONT_SCALE);
  });
});

describe('MenuItemRow price (owner’s recording, 2026-12-29: «2 × · 30 000 soʻm» read as two of something)', () => {
  const dish = (...prices: number[]) =>
    ({ id: 'd', name_uz: 'Kuska', name_ru: '', active: true, portions: prices.map((price, i) => ({ id: `p${i}`, label: `${i}`, price })) }) as unknown as MenuItem;
  const show = (item: MenuItem) =>
    render(
      <I18nProvider>
        <MenuItemRow item={item} onPress={() => undefined} />
      </I18nProvider>,
    );

  it('says «from» only where the portions cost differently', async () => {
    await show(dish(55_000, 30_000));
    expect(screen.getByText(/^30\s000\ssoʻmdan$/)).toBeTruthy();
    await show(dish(30_000, 30_000));
    expect(screen.getByText(/^30\s000\ssoʻm$/)).toBeTruthy();
    expect(screen.queryByText(/×/)).toBeNull();
  });
});

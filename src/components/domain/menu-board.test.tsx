import { act, fireEvent, render, screen } from '@testing-library/react-native';

import type { MenuItem } from '@/data/contract';
import { I18nProvider, translate } from '@/i18n';

import { DishCard } from './menu-board';

/**
 * The «Menyu» phone may be handed to guests: a dish shows its photo when the kassa has one, otherwise (or when the photo
 * fails) a clean text card — never an empty grey box — and always every portion's price.
 */
const dish = (patch: Partial<MenuItem> = {}): MenuItem => ({
  id: 'mi-osh', name_uz: 'Osh', name_ru: 'Плов', station: 'oshxona', target_min: 20, active: true, stopped: false,
  portions: [
    { id: 'p1', label: '1 porsiya', price: 45_000 },
    { id: 'p2', label: '0.5 porsiya', price: 25_000 },
  ],
  image: '/v1/menu/items/mi-osh/image?v=1',
  ...patch,
});
const photo = { uri: 'http://192.168.1.10:7070/v1/menu/items/mi-osh/image?v=1', headers: {} };
const card = (item: MenuItem, source: typeof photo | null) =>
  render(
    <I18nProvider>
      <DishCard item={item} photo={source} />
    </I18nProvider>,
  );

describe('a dish on the menu board', () => {
  it('shows the photo, the name and every portion with its price', async () => {
    await card(dish(), photo);
    expect(screen.getByText('Osh')).toBeTruthy();
    expect(screen.getByText('1 porsiya')).toBeTruthy();
    expect(screen.getByText('0.5 porsiya')).toBeTruthy();
    expect(screen.getByText(/45 000/)).toBeTruthy();
    expect(screen.getByText(/25 000/)).toBeTruthy();
    expect(screen.getByRole('image', { name: 'Osh' })).toBeTruthy();
  });

  it('drops a photo that fails to load and keeps the text card', async () => {
    await card(dish(), photo);
    const image = screen.getByRole('image', { name: 'Osh' });
    await act(async () => fireEvent(image, 'error', { nativeEvent: { error: '403' } }));
    expect(screen.queryByRole('image')).toBeNull();
    expect(screen.getByText('Osh')).toBeTruthy();
  });

  it('has no picture box at all when the kassa sends no photo', async () => {
    await card(dish({ image: null }), null);
    expect(screen.queryByRole('image')).toBeNull();
    expect(screen.getByText('Osh')).toBeTruthy();
  });

  it('marks a sold-out dish «Tugagan» (it stays on the menu, as for the waiter)', async () => {
    await card(dish({ active: false, stopped: true }), null);
    expect(screen.getByText(translate('uz', 'menu.stopped'))).toBeTruthy();
  });
});

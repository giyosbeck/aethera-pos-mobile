import { render, screen } from '@testing-library/react-native';

import { Text } from '@/components/primitives/text';

import { ItemList } from './item-list';

/**
 * The waiter's menu is about 150 dishes with 50–65 photos (OTA 8): a list that mounted every row would fetch every photo
 * the moment it opened. Only the rows near the screen are there at first; the rest come as it scrolls.
 */
describe('a long list in a screen', () => {
  it('mounts the first rows, not all 150, so photos further down are not fetched yet', async () => {
    const dishes = Array.from({ length: 150 }, (_, i) => `dish ${i}`);
    await render(
      <ItemList items={dishes} keyOf={(d) => d}>
        {(d) => <Text>{d}</Text>}
      </ItemList>,
    );
    expect(screen.getByText('dish 0')).toBeTruthy();
    expect(screen.queryByText('dish 149')).toBeNull();
  });

  it('shows what is above the rows (an error, an empty search) and nothing extra when there is none', async () => {
    const view = await render(
      <ItemList items={[] as string[]} keyOf={(d) => d} top={<Text>Hech narsa topilmadi</Text>}>
        {(d) => <Text>{d}</Text>}
      </ItemList>,
    );
    expect(screen.getByText('Hech narsa topilmadi')).toBeTruthy();
    await view.rerender(
      <ItemList items={['Osh']} keyOf={(d) => d} top={null}>
        {(d) => <Text>{d}</Text>}
      </ItemList>,
    );
    expect(screen.getByText('Osh')).toBeTruthy();
    expect(screen.queryByText('Hech narsa topilmadi')).toBeNull();
  });
});

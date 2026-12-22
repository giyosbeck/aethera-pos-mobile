import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { DishThumb } from './photo';

/**
 * OTA 8 (owner 2026-12-14: photos on every menu surface): a dish's photo beside its name in the waiter's lists. A dish
 * without one must look exactly as before photos; a photo that does not come must not move the row or say anything.
 */
const photo = (v: string) => ({ uri: `http://192.168.1.10:7070/v1/menu/items/mi-osh/image?v=${v}`, headers: {} });

describe('a dish photo beside its name in a list', () => {
  it('is nothing at all when the kassa has no photo, so that row stays as it was before photos', async () => {
    const view = await render(<DishThumb source={null} label="Osh" />);
    expect(view.toJSON()).toBeNull();
  });

  it('keeps its square with a quiet sign when the photo does not come (offline, 403, 404): no message, no jump', async () => {
    const view = await render(<DishThumb source={photo('1')} label="Osh" />);
    await act(async () => fireEvent(screen.getByLabelText('Osh'), 'error', { nativeEvent: { error: '404' } }));
    expect(screen.queryByLabelText('Osh')).toBeNull();
    // The square itself stays (the row keeps its height).
    expect(view.toJSON()).not.toBeNull();
  });

  it('tries again when the photo changes (a new ?v=), not on every re-render of the same one', async () => {
    const view = await render(<DishThumb source={photo('1')} label="Osh" />);
    await act(async () => fireEvent(screen.getByLabelText('Osh'), 'error', { nativeEvent: { error: '403' } }));
    await view.rerender(<DishThumb source={photo('1')} label="Osh" />);
    expect(screen.queryByLabelText('Osh')).toBeNull();
    await view.rerender(<DishThumb source={photo('2')} label="Osh" />);
    expect(screen.getByLabelText('Osh')).toBeTruthy();
  });
});

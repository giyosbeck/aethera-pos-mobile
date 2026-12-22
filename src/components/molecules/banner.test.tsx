import { render, screen, within } from '@testing-library/react-native';

import { Banner } from './banner';

/**
 * On the restaurant Wi-Fi the super admin's / owner's home shows a note with a long action («Hamma bizneslar — bulut
 * orqali kirish», e2e 2026-12-21, OTA 22 on Android): beside the message that button left the text a one-word column
 * down the whole screen. A long action goes on its own line under the message; short ones («Ha», «Tushunarli») stay
 * beside it.
 */
const message = 'Restoran Wi-Fiʼsida faqat shu restoran koʻrinadi. Bulut orqali kirsangiz — hamma bizneslar va restoranlar.';
const long = 'Hamma bizneslar — bulut orqali kirish';

describe('Banner', () => {
  it('puts a stacked action under the message, not beside it', async () => {
    await render(<Banner tone="accent" message={message} stacked action={{ title: long, onPress: () => {} }} />);
    expect(within(screen.getByTestId('banner-line')).getByText(message)).toBeTruthy();
    expect(within(screen.getByTestId('banner-line')).queryByText(long)).toBeNull();
    expect(screen.getByText(long)).toBeTruthy();
  });

  it('keeps a short action beside the message', async () => {
    await render(<Banner tone="warning" message="Rostdanmi?" action={{ title: 'Ha', onPress: () => {} }} />);
    expect(within(screen.getByTestId('banner-line')).getByText('Ha')).toBeTruthy();
  });
});

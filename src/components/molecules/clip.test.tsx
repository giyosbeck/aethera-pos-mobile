import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { ClipFrame } from './clip';

/**
 * The camera GIF on a signal's page is the evidence (owner 2026-12-19): shown inside the app, never via a link. Off the
 * restaurant Wi-Fi it cannot load — the frame must say so in place instead of staying blank or spinning forever.
 */
const props = (uri: string) => ({ uri, label: 'Stol 05-5: 3:00 kutish', caption: '3:30 video → 15 s', failedText: 'Wi-Fi only', loadingText: 'loading' });

describe('the camera GIF frame', () => {
  it('shows the GIF with a label a screen reader can read, and says it is loading until it arrives', async () => {
    await render(<ClipFrame {...props('http://192.168.0.20:18080/klip/d/a-0180.gif?k=s')} />);
    expect(screen.getByLabelText('Stol 05-5: 3:00 kutish')).toBeTruthy();
    expect(screen.getByText('loading')).toBeTruthy();
    await act(async () => fireEvent(screen.getByLabelText('Stol 05-5: 3:00 kutish'), 'load', { nativeEvent: {} }));
    expect(screen.queryByText('loading')).toBeNull();
  });

  it('says why when the GIF does not come (not on the restaurant Wi-Fi), keeping its place', async () => {
    await render(<ClipFrame {...props('http://192.168.0.20:18080/klip/d/a-0180.gif?k=s')} />);
    await act(async () => fireEvent(screen.getByLabelText('Stol 05-5: 3:00 kutish'), 'error', { nativeEvent: { error: 'timeout' } }));
    expect(screen.getByText('Wi-Fi only')).toBeTruthy();
    expect(screen.getByText('3:30 video → 15 s')).toBeTruthy();
  });

  it('tries again for another minute’s GIF after one failed', async () => {
    const view = await render(<ClipFrame {...props('http://h/klip/d/a-0120.gif')} />);
    await act(async () => fireEvent(screen.getByLabelText('Stol 05-5: 3:00 kutish'), 'error', { nativeEvent: { error: 'x' } }));
    await view.rerender(<ClipFrame {...props('http://h/klip/d/a-0180.gif')} />);
    expect(screen.queryByText('Wi-Fi only')).toBeNull();
    expect(screen.getByLabelText('Stol 05-5: 3:00 kutish')).toBeTruthy();
  });
});

import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import { BackHandler, Linking } from 'react-native';

import { Text } from '@/components/primitives/text';
import { useCart } from '@/data/cart-store';
import { I18nProvider } from '@/i18n';
import type { FindNewer } from '@/update/use-version-gate';

import { UpdateGate } from './update-gate';

/** Owner 2026-12-23: «userlar hech qachon eski versiya bilan qolib ketishi kerak emas» — but never mid-order. */
let mockPagesOverHome = false;
jest.mock('expo-router', () => ({ useRouter: () => ({ canDismiss: () => mockPagesOverHome }), useSegments: () => ['waiter'] }));
type MockApk = { state: { phase: string; release?: object; reason?: string }; install: () => Promise<void> };
const idle: MockApk = { state: { phase: 'idle' }, install: jest.fn(async () => undefined) };
let mockApk = idle;
jest.mock('@/data/apk-update', () => ({ useApkUpdate: () => mockApk }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const PLAY = 'https://play.google.com/store/apps/details?id=uz.aethera.pos';
const newer: FindNewer = async () => ({ version: '1.0.6', storeUrl: PLAY });
const app = (find: FindNewer) => (
  <I18nProvider>
    <UpdateGate find={find}>
      <Text>zal</Text>
    </UpdateGate>
  </I18nProvider>
);
const open = (find: FindNewer = newer) => render(app(find));

beforeEach(() => {
  jest.clearAllMocks(); // React Native's own test Linking is a mock that remembers calls
  mockPagesOverHome = false;
  mockApk = idle;
});
afterEach(() => jest.restoreAllMocks());

describe('UpdateGate', () => {
  it('replaces the app, and the only way on is the store', async () => {
    const back = jest.spyOn(BackHandler, 'addEventListener');
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await open();
    expect(await screen.findByText('Yangilash majburiy')).toBeOnTheScreen();
    expect(screen.queryByText('zal')).toBeNull();
    expect((back.mock.calls.at(-1)?.[1] as () => unknown)()).toBe(true);
    await fireEvent.press(screen.getByText('Yangilash'));
    expect(openURL).toHaveBeenCalledWith(PLAY);
  });

  it('lets people work when nothing newer is known (offline, server down, a review build)', async () => {
    await open(async () => null);
    expect(screen.getByText('zal')).toBeOnTheScreen();
  });

  it('waits while picked dishes have not gone to the kitchen, then blocks', async () => {
    const { result } = await renderHook(() => useCart('order-1'));
    const line = { menuItemId: 'm', portionId: 'p', nameUz: 'Osh', nameRu: 'Плов', label: '', price: 1, qty: 1, comment: '' };
    await act(async () => result.current.add(line));
    await open();
    expect(screen.getByText('zal')).toBeOnTheScreen();
    await act(async () => result.current.clear());
    expect(await screen.findByText('Yangilash majburiy')).toBeOnTheScreen();
  });

  it('waits while a page is open over the home (an order, a form)', async () => {
    mockPagesOverHome = true;
    const { rerender } = await open();
    expect(screen.getByText('zal')).toBeOnTheScreen();
    mockPagesOverHome = false;
    await rerender(app(newer));
    expect(screen.getByText('Yangilash majburiy')).toBeOnTheScreen();
  });

  it('installs our own APK when it is already downloaded, instead of opening a link', async () => {
    mockApk = { state: { phase: 'ready' }, install: jest.fn(async () => undefined) };
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await open();
    await fireEvent.press(await screen.findByText('Yangilash'));
    expect(mockApk.install).toHaveBeenCalledTimes(1);
    expect(openURL).not.toHaveBeenCalled();
  });
});

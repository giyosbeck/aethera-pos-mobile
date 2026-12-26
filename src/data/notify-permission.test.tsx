import { act, renderHook } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';

import { prepareNotifications, useNotificationsRefused } from './notify-permission';

/**
 * The first question after a sign-in comes from two places at once (the app shell and the waiter's tables). Android
 * queued both, so «Ruxsat bermaslik» had to be pressed twice, and twice is «never ask again» there.
 */
const mock = { granted: false, answer: (_granted: boolean) => undefined as void };
jest.mock('expo-application', () => ({ applicationId: 'uz.aethera.pos' }));
jest.mock('expo-notifications', () => ({
  // Android 13+ before the first question: denied, and it can be asked (`areNotificationsEnabled` is false).
  getPermissionsAsync: jest.fn(async () => ({ granted: mock.granted, canAskAgain: true })),
  requestPermissionsAsync: jest.fn(() => new Promise<void>((resolve) => {
    mock.answer = (granted) => {
      mock.granted = granted;
      resolve();
    };
  })),
  setNotificationChannelAsync: jest.fn(async () => null),
  AndroidImportance: { MAX: 5 },
}));
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 10)));

beforeEach(() => {
  mock.granted = false;
  jest.clearAllMocks();
});

it('asks once, and says «refused» only after the answer', async () => {
  void prepareNotifications();
  void prepareNotifications();
  const { result } = await renderHook(() => useNotificationsRefused());
  await settle();
  expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
  expect(result.current).toBe(false); // the question is on the screen
  mock.answer(false);
  await settle();
  expect(result.current).toBe(true);
  expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
});

it('asked again and allowed: not refused, and not while the question is up either', async () => {
  const { result } = await renderHook(() => useNotificationsRefused());
  await settle();
  expect(result.current).toBe(true);
  void prepareNotifications();
  await settle();
  expect(result.current).toBe(false);
  mock.answer(true);
  await settle();
  expect(result.current).toBe(false);
});

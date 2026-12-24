import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook } from '@testing-library/react-native';

import { getLocationPermissionState } from '@/lib/location/permission';
import { getNotificationPermissionState } from '@/lib/notifications';
import type { LocationMode } from '@/lib/settings/types';
import { useSoftAsk } from './useSoftAsk';

jest.mock('@/lib/location/permission', () => ({ getLocationPermissionState: jest.fn() }));
jest.mock('@/lib/notifications', () => ({ getNotificationPermissionState: jest.fn() }));

beforeEach(async () => {
  jest.useFakeTimers();
  await AsyncStorage.clear();
  jest.mocked(getLocationPermissionState).mockResolvedValue('undetermined');
  jest.mocked(getNotificationPermissionState).mockResolvedValue('undetermined');
});
afterEach(() => { jest.useRealTimers(); });

type Answers = { mode: LocationMode; reminders: boolean };
async function ask(initialProps: Answers) {
  const hook = await renderHook(({ mode, reminders }: Answers) => useSoftAsk(true, mode, reminders), { initialProps });
  await act(async () => { await jest.advanceTimersByTimeAsync(1100); });
  return hook;
}

it('a town chosen elsewhere answers the question about the position for good', async () => {
  const { result, rerender } = await ask({ mode: 'gps', reminders: false });
  expect(result.current.card).toBe('location');
  await rerender({ mode: 'manual', reminders: false });
  expect(result.current.card).toBeNull();
  await rerender({ mode: 'gps', reminders: false });
  await act(async () => { await jest.advanceTimersByTimeAsync(5000); });
  expect(result.current.card).toBeNull();
});

it('reminders turned on elsewhere are not asked about again when they are turned off', async () => {
  const { result, rerender } = await ask({ mode: 'manual', reminders: false });
  expect(result.current.card).toBe('notifications');
  await rerender({ mode: 'manual', reminders: true });
  expect(result.current.card).toBeNull();
  await rerender({ mode: 'manual', reminders: false });
  await act(async () => { await jest.advanceTimersByTimeAsync(5000); });
  expect(result.current.card).toBeNull();
});

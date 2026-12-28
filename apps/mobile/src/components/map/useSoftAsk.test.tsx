import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook } from '@testing-library/react-native';

import { getLocationPermissionState } from '@/lib/location/permission';
import { getNotificationPermissionState, reminderChannelBlocked } from '@/lib/notifications';
import { setRemindersFailed } from '@/lib/reminder-failure';
import { blockedHint } from '@/lib/reminder-trouble';
import { DEFAULT_SETTINGS, type LocationMode } from '@/lib/settings/types';
import { useSoftAsk } from './useSoftAsk';

jest.mock('@/lib/location/permission', () => ({ getLocationPermissionState: jest.fn() }));
jest.mock('@/lib/notifications', () => ({
  getNotificationPermissionState: jest.fn(), alertsPerDay: () => 5, reminderChannelBlocked: jest.fn(async () => false),
}));

beforeEach(async () => {
  jest.useFakeTimers();
  await AsyncStorage.clear();
  jest.mocked(getLocationPermissionState).mockResolvedValue('undetermined');
  jest.mocked(getNotificationPermissionState).mockResolvedValue('undetermined');
});
afterEach(() => { jest.useRealTimers(); setRemindersFailed(false); });

type Answers = { mode: LocationMode; reminders: boolean };
async function ask(initialProps: Answers) {
  const hook = await renderHook(({ mode, reminders }: Answers) => useSoftAsk(true, { ...DEFAULT_SETTINGS, locationMode: mode,
    notifications: { ...DEFAULT_SETTINGS.notifications, enabled: reminders } }), { initialProps });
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

// Reminders on in the app and off in the phone: nothing ever came, and only Påminnelser said why.
describe('reminders that cannot reach the reader', () => {
  /** A new launch, which is what the hints count. */
  const launch = async () => {
    blockedHint.resetLaunchCountForTests();
    const { result, unmount } = await ask({ mode: 'manual', reminders: true });
    const { card } = result.current;
    await unmount();
    return card;
  };

  it('are said twice at most, and again when they have worked in between', async () => {
    jest.mocked(getNotificationPermissionState).mockResolvedValue('denied');
    expect([await launch(), await launch(), await launch(), await launch(), await launch(), await launch()])
      .toEqual(['blocked', null, null, 'blocked', null, null]);
    jest.mocked(getNotificationPermissionState).mockResolvedValue('granted');
    expect(await launch()).toBeNull();
    jest.mocked(getNotificationPermissionState).mockResolvedValue('denied');
    expect(await launch()).toBe('blocked');
  });

  it('tells a phone that has not been asked from one that said no, and sees a silenced category', async () => {
    expect(await launch()).toBe('unasked');
    await AsyncStorage.clear();
    jest.mocked(getNotificationPermissionState).mockResolvedValue('granted');
    jest.mocked(reminderChannelBlocked).mockResolvedValueOnce(true);
    expect(await launch()).toBe('blocked');
  });

  it('shows a schedule that fails after the map has settled, until it has been set', async () => {
    jest.mocked(getNotificationPermissionState).mockResolvedValue('granted');
    const { result } = await ask({ mode: 'manual', reminders: true });
    expect(result.current.card).toBeNull();
    await act(async () => { setRemindersFailed(true); });
    await act(async () => { await jest.advanceTimersByTimeAsync(1100); });
    expect(result.current.card).toBe('failed');
    await act(async () => { setRemindersFailed(false); });
    expect(result.current.card).toBeNull();
  });
});

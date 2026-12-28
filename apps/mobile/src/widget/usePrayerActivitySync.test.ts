import { act, renderHook } from '@testing-library/react-native';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { AppState, Platform, type AppStateStatus } from 'react-native';

import { DEFAULT_SETTINGS, type PrayerSettings } from '@/lib/settings/types';
import { oracleTimes } from '@/test-utils/prayer-oracle';
import { syncAndroidPrayerNotification } from './android-ongoing';
import { syncPrayerLiveActivity } from './live-activity';
import { usePrayerActivitySync } from './usePrayerActivitySync';

jest.mock('./live-activity', () => ({
  LIVE_ACTIVITY_WINDOW_MS: 3_600_000,
  syncPrayerLiveActivity: jest.fn(async () => {}),
}));
jest.mock('./android-ongoing', () => ({ syncAndroidPrayerNotification: jest.fn(async () => {}) }));
jest.mock('@/lib/device-zone', () => ({ useDeviceClockRevision: () => 0 }));
const coords = { latitude: 59.3293, longitude: 18.0686 };
const times = oracleTimes(coords, new Date(2026, 2, 20));
const at = times.asr.getTime();
const sync = jest.mocked(syncPrayerLiveActivity);
let stateListener: ((state: AppStateStatus) => void) | undefined;
const originalPlatform = Platform.OS;

beforeEach(() => {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
  Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' });
  jest.useFakeTimers({ now: at - 30 * 60_000 });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    stateListener = listener;
    return { remove: jest.fn() };
  });
  sync.mockClear();
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatform });
});
const mount = () => renderHook(() => usePrayerActivitySync(coords, DEFAULT_SETTINGS, true));

describe('foreground Live Activity boundaries', () => {
  it('skips cosmetic changes but reconciles changed prayer calculations', async () => {
    const hook = await renderHook(
      ({ settings }: { settings: PrayerSettings }) => usePrayerActivitySync(coords, settings, true),
      { initialProps: { settings: DEFAULT_SETTINGS } },
    );
    expect(sync).toHaveBeenCalledTimes(1);
    const cosmetic = { ...DEFAULT_SETTINGS, theme: 'dark' as const, hijriOffset: 1 };
    await hook.rerender({ settings: cosmetic });
    expect(sync).toHaveBeenCalledTimes(1);
    const changed = { ...cosmetic, madhab: 'hanafi' as const };
    await hook.rerender({ settings: changed });
    expect(sync).toHaveBeenCalledTimes(2);
    expect(sync).toHaveBeenLastCalledWith(coords, changed, expect.any(Number), expect.objectContaining({ canStart: true }));
    await hook.unmount();
  });
  it('clears disabled Android reminders without scheduling more work', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    const settings = { ...DEFAULT_SETTINGS, notifications: { ...DEFAULT_SETTINGS.notifications, enabled: false } };
    const hook = await renderHook(() => usePrayerActivitySync(coords, settings, true));
    expect(syncAndroidPrayerNotification).toHaveBeenCalledTimes(1);
    await act(async () => { jest.advanceTimersByTime(4 * 3_600_000); });
    expect(syncAndroidPrayerNotification).toHaveBeenCalledTimes(1);
    await hook.unmount();
  });
  it('reconciles after the prayer without requiring another foreground event', async () => {
    const hook = await mount();
    expect(sync).toHaveBeenCalledTimes(1);
    await act(async () => { jest.advanceTimersByTime(30 * 60_000 + 1000); });
    expect(sync).toHaveBeenLastCalledWith(coords, DEFAULT_SETTINGS, at + 1000, expect.objectContaining({ canStart: true }));
    await hook.unmount();
  });
  it('enters the one-hour window while the app remains open', async () => {
    jest.setSystemTime(at - 90 * 60_000);
    const hook = await mount();
    await act(async () => { jest.advanceTimersByTime(30 * 60_000); });
    expect(sync).toHaveBeenLastCalledWith(coords, DEFAULT_SETTINGS, at - 60 * 60_000, expect.objectContaining({ canStart: true }));
    await hook.unmount();
  });
  it('enters the sunrise window while Fajr is active', async () => {
    const start = times.sunrise.getTime() - 3_600_000;
    jest.setSystemTime(start - 60_000);
    const hook = await mount();
    await act(async () => { jest.advanceTimersByTime(60_000); });
    expect(sync).toHaveBeenLastCalledWith(coords, DEFAULT_SETTINGS, start, expect.objectContaining({ canStart: true }));
    await hook.unmount();
  });
  it('stops the foreground timer while suspended and refreshes on return', async () => {
    const hook = await mount();
    const count = sync.mock.calls.length;
    expect(sync.mock.calls[0]?.[3]?.current?.nextAtMs).toBe(at);
    await act(async () => { stateListener?.('inactive'); });
    await act(async () => { stateListener?.('background'); });
    await act(async () => { jest.advanceTimersByTime(35 * 60_000); });
    expect(sync).toHaveBeenCalledTimes(count);
    await act(async () => { stateListener?.('active'); });
    expect(sync).toHaveBeenCalledTimes(count + 1);
    expect(sync).toHaveBeenLastCalledWith(coords, DEFAULT_SETTINGS, expect.any(Number), expect.objectContaining({ canStart: true }));
    await hook.unmount();
  });
});

import { afterEach, expect, it, jest } from '@jest/globals';
import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import { updateDeviceClock } from '../device-zone';
import { useSettingsClock } from './useSettingsClock';

const initialState = AppState.currentState;
afterEach(() => {
  AppState.currentState = initialState;
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('refreshes settings at midnight, on resume and after changing the system clock', async () => {
  jest.useFakeTimers();
  const midnight = Date.parse('2026-03-29T00:00:00+01:00');
  jest.setSystemTime(midnight - 500);
  AppState.currentState = 'active';
  const listeners = new Set<(state: AppStateStatus) => void>();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    listeners.add(listener);
    return { remove() { listeners.delete(listener); } };
  });
  const state = (value: AppStateStatus) => act(() => {
    AppState.currentState = value;
    listeners.forEach(fn => fn(value));
  });
  const { result, rerender, unmount } = await renderHook((active: boolean) => useSettingsClock(active), { initialProps: true });
  await act(() => { jest.advanceTimersByTime(500); });
  expect(result.current.getTime()).toBe(midnight);
  await state('background');
  await act(() => { jest.advanceTimersByTime(90_000); });
  expect(result.current.getTime()).toBe(midnight);
  await state('active');
  expect(result.current.getTime()).toBe(midnight + 90_000);
  jest.setSystemTime(midnight - 5000);
  await act(() => updateDeviceClock(true));
  expect(result.current.getTime()).toBe(midnight - 5000);
  await rerender(false);
  await act(() => { jest.advanceTimersByTime(60_000); });
  expect(result.current.getTime()).toBe(midnight - 5000);
  await unmount();
  expect(listeners.size).toBe(0);
});

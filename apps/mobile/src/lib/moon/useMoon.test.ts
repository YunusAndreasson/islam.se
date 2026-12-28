import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import { updateDeviceClock } from '@/lib/device-zone';
import { useSolarClock } from '@/lib/solar/useSolarClock';
import { useCoarseNow } from './useMoon';

const MINUTE = 60_000;
let listeners: Set<(state: AppStateStatus) => void>;
let originalState: typeof AppState.currentState;

// React's renderer keeps its own timers, so count just the clock timers.
let liveClockTimers: Set<unknown>;

beforeEach(() => {
  jest.useFakeTimers();
  liveClockTimers = new Set();
  const startInterval = globalThis.setInterval;
  const stopInterval = globalThis.clearInterval;
  jest.spyOn(globalThis, 'setInterval').mockImplementation((...args: Parameters<typeof setInterval>) => {
    const id = startInterval(...args);
    liveClockTimers.add(id);
    return id;
  });
  jest.spyOn(globalThis, 'clearInterval').mockImplementation((id?: Parameters<typeof clearInterval>[0]) => {
    liveClockTimers.delete(id);
    stopInterval(id);
  });
  // Lunar ticks use a self-rescheduling timeout. The cleanup tests start
  // on a whole minute, so their delay distinguishes them from renderer timers.
  const schedule = globalThis.setTimeout;
  const cancel = globalThis.clearTimeout;
  jest.spyOn(globalThis, 'setTimeout').mockImplementation((...args: Parameters<typeof setTimeout>) => {
    if (args[1] !== MINUTE) return schedule(...args);
    const id = schedule(() => {
      liveClockTimers.delete(id);
      args[0]();
    }, MINUTE);
    liveClockTimers.add(id);
    return id;
  });
  jest.spyOn(globalThis, 'clearTimeout').mockImplementation((id?: Parameters<typeof clearTimeout>[0]) => {
    liveClockTimers.delete(id);
    cancel(id);
  });
  jest.setSystemTime(new Date('2026-09-15T10:00:00Z'));
  originalState = AppState.currentState;
  AppState.currentState = 'active';
  listeners = new Set();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    listeners.add(listener);
    return { remove: () => { listeners.delete(listener); } };
  });
});
afterEach(() => {
  AppState.currentState = originalState;
  jest.restoreAllMocks();
  jest.useRealTimers();
});
async function changeState(state: AppStateStatus) {
  await act(() => {
    AppState.currentState = state;
    for (const listener of listeners) listener(state);
  });
}

describe('visible clocks', () => {
  it('realigns a running moon clock immediately on a system clock change', async () => {
    const { result } = await renderHook(() => useCoarseNow(MINUTE));
    const later = result.current + 4 * 60 * MINUTE;
    jest.setSystemTime(later);
    await act(() => updateDeviceClock(true));
    expect(result.current).toBe(later);
    expect(liveClockTimers.size).toBe(1);
  });

  it('rolls over at midnight even when opened one second before it', async () => {
    const midnight = Date.parse('2026-09-15T00:00:00+02:00');
    jest.setSystemTime(midnight - 1000);
    const { result } = await renderHook(() => useCoarseNow(MINUTE));
    expect(result.current).toBe(midnight - MINUTE);
    await act(() => jest.advanceTimersByTime(1000));
    expect(result.current).toBe(midnight);
    await act(() => jest.advanceTimersByTime(MINUTE));
    expect(result.current).toBe(midnight + MINUTE);
    expect(liveClockTimers.size).toBe(1);
    await changeState('background');
    expect(liveClockTimers.size).toBe(0);
  });

  it('removes 10 lunar updates per 10 hidden minutes, resynchronizing on focus', async () => {
    const { result, rerender } = await renderHook<number, { active: boolean }>(
      ({ active }) => useCoarseNow(MINUTE, active),
      { initialProps: { active: true } },
    );
    let updates = 0;
    let previous = result.current;
    const tenMinutes = async () => {
      for (let i = 0; i < 10; i++) {
        await act(() => jest.advanceTimersByTime(MINUTE));
        if (result.current !== previous) updates++;
        previous = result.current;
      }
    };
    await tenMinutes();
    expect(updates).toBe(10);
    await rerender({ active: false });
    updates = 0;
    await tenMinutes();
    expect(updates).toBe(0);
    await rerender({ active: true });
    expect(result.current).toBe(Date.now());
  });

  it('stops in background, avoids duplicate foreground timers, and cleans up on unmount', async () => {
    const { result, unmount } = await renderHook(() => useCoarseNow(MINUTE));
    const before = result.current;
    await changeState('background');
    await act(() => jest.advanceTimersByTime(10 * MINUTE));
    expect(result.current).toBe(before);
    expect(liveClockTimers.size).toBe(0);
    await changeState('active');
    expect(result.current).toBe(Date.now());
    await changeState('active');
    expect(liveClockTimers.size).toBe(1);
    await unmount();
    expect(liveClockTimers.size).toBe(0);
    expect(listeners.size).toBe(0);
  });

  it('starts no lunar timer when mounted in background', async () => {
    AppState.currentState = 'background';
    const { result } = await renderHook(() => useCoarseNow(MINUTE));
    const before = result.current;
    await act(() => jest.advanceTimersByTime(10 * MINUTE));
    expect(result.current).toBe(before);
    expect(liveClockTimers.size).toBe(0);
    await changeState('active');
    expect(result.current).toBe(Date.now());
  });

  it('removes 20 solar ticks per 10 inactive minutes and preserves a parked scrub', async () => {
    const { result, rerender } = await renderHook<ReturnType<typeof useSolarClock>, { active: boolean }>(
      ({ active }) => useSolarClock(active),
      { initialProps: { active: true } },
    );
    let updates = 0;
    let previous = result.current.now;
    for (let i = 0; i < 20; i++) {
      await act(() => jest.advanceTimersByTime(MINUTE / 2));
      if (result.current.now !== previous) updates++;
      previous = result.current.now;
    }
    expect(updates).toBe(20);
    await rerender({ active: false });
    await act(() => jest.advanceTimersByTime(10 * MINUTE));
    expect(result.current.now).toBe(previous);
    expect(liveClockTimers.size).toBe(0);
    await rerender({ active: true });
    expect(result.current.now).toBe(Date.now());
    await act(() => result.current.setFraction(0.25));
    const parked = result.current.now;
    await rerender({ active: false });
    await act(() => jest.advanceTimersByTime(10 * MINUTE));
    await rerender({ active: true });
    expect(result.current.now).toBe(parked);
    expect(result.current.mode).toBe('scrub');
  });
});

import { afterEach, expect, it, jest } from '@jest/globals';
import { act, renderHook } from '@testing-library/react-native';
import { DEFAULT_COORDS, DEFAULT_SETTINGS } from '@/lib/settings/types';
import { fajrExample, seasonalGrid } from '@/lib/solar/demo-year';
import { buildLines } from '@/lib/solar/field';
import { useDawnPlayback } from './SeasonStory';

afterEach(() => { jest.useRealTimers(); });

it('waits for play, pauses, holds the arrival and can be replayed', async () => {
  jest.useFakeTimers();
  const { result } = await renderHook(() => useDawnPlayback(true, true, false));
  const advance = (ms: number) => act(() => { jest.advanceTimersByTime(ms); });
  const tap = () => act(() => result.current.toggle());
  await advance(15000);
  expect(result.current.progress).toBe(0);
  await tap();
  await advance(6000);
  expect(result.current.progress).toBeCloseTo(0.5);
  await tap();
  await advance(6000);
  expect(result.current.progress).toBeCloseTo(0.5);
  await tap();
  await advance(6080);
  expect(result.current.progress).toBe(1);
  expect(result.current.playing).toBe(false);
  await tap();
  expect(result.current.progress).toBe(0);
});

it('offers two stationary frames with reduced motion', async () => {
  const { result } = await renderHook(() => useDawnPlayback(true, true, true));
  await act(() => result.current.toggle());
  expect(result.current.progress).toBe(1);
  expect(result.current.playing).toBe(false);
  await act(() => result.current.toggle());
  expect(result.current.progress).toBe(0);
});

it('moves the dawn line west to Stockholm at its calculated fajr time', () => {
  const { instant, dayStart } = fajrExample(2026, 2, DEFAULT_SETTINGS);
  const grid = seasonalGrid(dayStart, DEFAULT_SETTINGS);
  const { latitude, longitude } = DEFAULT_COORDS;
  function crossing(minutesBefore: number) {
    const line = buildLines(grid, instant! - minutesBefore * 60000, undefined, ['fajr']);
    for (const path of line.lines.features[0]!.geometry.coordinates) {
      for (let i = 1; i < path.length; i++) {
        const [x, y] = path[i - 1]!;
        const [u, v] = path[i]!;
        if ((y - latitude) * (v - latitude) <= 0) return x + (u - x) * (latitude - y) / (v - y);
      }
    }
    throw new Error('No crossing at Stockholm latitude');
  }
  expect(crossing(20)).toBeGreaterThan(longitude + 4);
  expect(crossing(10)).toBeCloseTo(longitude + 2.5, 0);
  expect(crossing(0)).toBeCloseTo(longitude, 0);
}, 30000);

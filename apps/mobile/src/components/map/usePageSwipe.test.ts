import { expect, it, jest } from '@jest/globals';
import { act, renderHook } from '@testing-library/react-native';
import { crossToJs } from '@/test-utils/animated';
import { swipeStep, usePageSwipe } from './usePageSwipe';

it('commits intentional horizontal swipes, including short flings, in reading order', () => {
  expect(swipeStep(-60, 10, 0, false)).toBe(1);
  expect(swipeStep(60, -10, 0, false)).toBe(-1);
  expect(swipeStep(-60, 0, 0, true)).toBe(-1);
  expect(swipeStep(20, 1, 600, false)).toBe(-1);
  expect(swipeStep(-20, 0, 600, false)).toBe(0);
  expect(swipeStep(20, 0, 200, false)).toBe(0);
  expect(swipeStep(60, 55, 600, false)).toBe(0);
  expect(swipeStep(5, 0, 1000, false)).toBe(0);
});

it('releases a cancelled pan without paging and commits a successful gesture just once', async () => {
  const page = jest.fn();
  const { result } = await renderHook(() => usePageSwipe(page));
  const { config } = result.current.gesture as unknown as {
    config: { onDeactivate: (event: typeof drag & { canceled: boolean }) => void };
  };
  const drag = { translationX: -84, translationY: 3, velocityX: -700 };
  await act(() => config.onDeactivate({ ...drag, canceled: true }));
  await crossToJs();
  expect(page).not.toHaveBeenCalled();
  await act(() => config.onDeactivate({ ...drag, canceled: false }));
  await crossToJs();
  expect(page).toHaveBeenCalledTimes(1);
  expect(page).toHaveBeenCalledWith(1);
});

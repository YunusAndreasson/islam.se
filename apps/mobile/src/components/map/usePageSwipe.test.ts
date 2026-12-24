import { expect, it, jest } from '@jest/globals';
import { act, render, renderHook, screen } from '@testing-library/react-native';
import { createElement } from 'react';
import Animated from 'react-native-reanimated';
import { animatedStyle, crossToJs } from '@/test-utils/animated';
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

it('turns the page only where asked to, and never for a swipe that came to nothing', async () => {
  jest.useFakeTimers();
  try {
    const drag = { translationX: -84, translationY: 3, velocityX: 0, canceled: false };
    const inkAfter = async (turns: boolean, translationX: number) => {
      let page!: ReturnType<typeof usePageSwipe>;
      const Page = () => {
        page = usePageSwipe(() => {}, turns);
        return createElement(Animated.View, { testID: 'page', style: page.style });
      };
      const { unmount } = await render(createElement(Page));
      const { config } = page.gesture as unknown as { config: { onDeactivate: (event: typeof drag) => void } };
      const ink = () => animatedStyle(screen.getByTestId('page')).opacity as number;
      await act(async () => { config.onDeactivate({ ...drag, translationX }); jest.advanceTimersByTime(80); });
      const during = ink();
      await act(async () => { jest.advanceTimersByTime(2000); });
      const after = ink();
      await unmount();
      return { during, after };
    };
    const turned = await inkAfter(true, -84);
    expect(turned.during).toBeLessThan(0.6);
    expect(turned.after).toBe(1);
    expect((await inkAfter(false, -84)).during).toBe(1);
    expect((await inkAfter(true, -10)).during).toBe(1);
  } finally {
    jest.useRealTimers();
  }
});

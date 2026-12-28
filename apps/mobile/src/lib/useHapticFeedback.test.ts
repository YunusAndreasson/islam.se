import { expect, it, jest } from '@jest/globals';
import { renderHook } from '@testing-library/react-native';
import { useIsFocused } from 'expo-router';
import { useHapticFeedback } from './useHapticFeedback';

jest.mock('expo-router', () => ({ useIsFocused: jest.fn() }));

it('only confirms actions from the current visible visit', async () => {
  const cue = jest.fn();
  const focused = jest.mocked(useIsFocused).mockReturnValue(true);
  const { result, rerender, unmount } = await renderHook(
    (active: boolean) => useHapticFeedback(active), { initialProps: true },
  );
  const first = result.current();
  first(cue);
  focused.mockReturnValue(false);
  await rerender(true);
  first(cue);
  const hidden = result.current();
  focused.mockReturnValue(true);
  await rerender(true);
  first(cue);
  hidden(cue);
  expect(cue).toHaveBeenCalledTimes(1);
  const second = result.current();
  second(cue);
  await rerender(false);
  second(cue);
  await rerender(true);
  const last = result.current();
  await unmount();
  last(cue);
  expect(cue).toHaveBeenCalledTimes(2);
});

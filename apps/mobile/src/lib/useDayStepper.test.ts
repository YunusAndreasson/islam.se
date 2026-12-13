import { expect, it, jest } from '@jest/globals';
import { renderHook } from '@testing-library/react-native';
import { hapticSelection } from './haptics';
import { MAX_DAY_OFFSET } from './solar/useSolarClock';
import { useDayStepper } from './useDayStepper';

jest.mock('./haptics', () => ({ hapticSelection: jest.fn() }));

it.each([1, -1] as const)('ticks only for accepted steps in a burst toward %s', async direction => {
  jest.clearAllMocks();
  const stepDay = jest.fn();
  const { result, rerender } = await renderHook(
    (dayOffset: number) => useDayStepper({ dayOffset, stepDay }),
    { initialProps: direction * (MAX_DAY_OFFSET - 2) },
  );
  for (let i = 0; i < 4; i++) result.current(direction);
  expect(stepDay).toHaveBeenCalledTimes(2);
  expect(hapticSelection).toHaveBeenCalledTimes(2);
  await rerender(0);
  result.current(direction);
  expect(stepDay).toHaveBeenCalledTimes(3);
  expect(hapticSelection).toHaveBeenCalledTimes(3);
});

it('accepts a step after returning from the calendar to the penultimate day', async () => {
  const stepDay = jest.fn();
  const day = MAX_DAY_OFFSET - 1;
  const { result, rerender } = await renderHook(
    (dayOffset: number) => useDayStepper({ dayOffset, stepDay }), { initialProps: day },
  );
  result.current(1);
  await rerender(MAX_DAY_OFFSET);
  await rerender(day);
  result.current(1);
  expect(stepDay).toHaveBeenCalledTimes(2);
});

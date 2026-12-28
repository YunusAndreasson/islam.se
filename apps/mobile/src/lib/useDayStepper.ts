import { useLayoutEffect, useRef } from 'react';
import { hapticSelection } from './haptics';
import { MAX_DAY_OFFSET, type SolarClock } from './solar/useSolarClock';

// Rapid presses can arrive together before the clock's transition commits. Count
// pending steps too so the last valid step ticks and further presses stay quiet.
export function useDayStepper({ dayOffset, stepDay }: Pick<SolarClock, 'dayOffset' | 'stepDay'>) {
  const requested = useRef(dayOffset);
  // A calendar jump or reset may revisit the same day after a completed burst.
  useLayoutEffect(() => { requested.current = dayOffset; }, [dayOffset]);
  return (delta: 1 | -1) => {
    const offset = requested.current + delta;
    if (Math.abs(offset) > MAX_DAY_OFFSET) return;
    requested.current = offset;
    hapticSelection();
    stepDay(delta);
  };
}

import { useRef } from 'react';
import { hapticSelection } from './haptics';
import { MAX_DAY_OFFSET, type SolarClock } from './solar/useSolarClock';

// Rapid presses can arrive together before the clock's transition commits. Count
// pending steps too so the last valid step ticks and further presses stay quiet.
export function useDayStepper({ dayOffset, stepDay }: Pick<SolarClock, 'dayOffset' | 'stepDay'>) {
  const requested = useRef({ from: dayOffset, offset: dayOffset });
  return (delta: 1 | -1) => {
    const base = requested.current.from === dayOffset ? requested.current.offset : dayOffset;
    const offset = base + delta;
    if (Math.abs(offset) > MAX_DAY_OFFSET) return;
    requested.current = { from: dayOffset, offset };
    hapticSelection();
    stepDay(delta);
  };
}

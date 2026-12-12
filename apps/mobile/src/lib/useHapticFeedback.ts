import { useIsFocused } from 'expo-router';
import { useCallback, useLayoutEffect, useRef } from 'react';

// Capture the visible visit when an async action starts. Returning to the screen
// later must not revive feedback from a previous visit.
export function useHapticFeedback(active = true) {
  const focused = useIsFocused();
  const visit = useRef<symbol | null>(null);
  useLayoutEffect(() => {
    if (!active || !focused) return;
    visit.current = Symbol();
    return () => { visit.current = null; };
  }, [active, focused]);
  return useCallback(() => {
    const started = visit.current;
    return (cue: () => void) => {
      if (started && started === visit.current) cue();
    };
  }, []);
}

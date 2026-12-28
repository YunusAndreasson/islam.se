import { useEffect } from 'react';
import { useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';

import { RESTING_TINT, SKY_TINT } from '@/components/ui/GlassSurface';
import type { Palette } from '@/theme/tokens';

const LOCK_SPRING = { damping: 14, stiffness: 240, mass: 0.5 };

// Reduce Motion keeps the colour change and the live direction, skipping only the pop.
export function useAimButton(aligned: boolean, c: Palette) {
  const scale = useSharedValue(1);
  const reduceMotion = useReducedMotion();
  useEffect(() => {
    scale.set(reduceMotion ? 1 : withSpring(aligned ? 1.12 : 1, LOCK_SPRING));
  }, [aligned, scale, reduceMotion]);
  return {
    lockScale: scale,
    glass: {
      tint: aligned ? c.highlightSoft : SKY_TINT,
      tintOpacity: aligned ? undefined : RESTING_TINT,
      rim: aligned ? c.highlightText : c.hairline,
    },
  };
}

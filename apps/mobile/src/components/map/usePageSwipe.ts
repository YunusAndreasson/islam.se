import { I18nManager } from 'react-native';
import { usePanGesture } from 'react-native-gesture-handler';
import { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { motion } from '@/theme/tokens';
import { scheduleOnRN } from 'react-native-worklets';

export function swipeStep(x: number, y: number, vx: number, rtl: boolean) {
  'worklet';
  if (Math.abs(x) < 18 || Math.abs(x) < Math.abs(y) * 1.5) return 0;
  if (Math.abs(x) < 52 && Math.sign(x) * vx < 550) return 0;
  return (x < 0) !== rtl ? 1 : -1;
}

export function usePageSwipe(step: (delta: 1 | -1) => void) {
  const rtl = I18nManager.isRTL;
  const reduced = useReducedMotion();
  const offset = useSharedValue(0);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: offset.get() }] }));
  const gesture = usePanGesture({
    activeOffsetX: [-16, 16],
    failOffsetY: [-10, 10],
    maxPointers: 1,
    onUpdate: e => {
      // Only a hint of travel. Keep controls within the glass card.
      if (!reduced) offset.set(12 * Math.tanh(e.translationX / 80));
    },
    onDeactivate: e => {
      if (!reduced) offset.set(withSpring(0, {
        ...motion.spring, velocity: e.canceled ? 0 : Math.max(-100, Math.min(100, e.velocityX * 0.1)),
      }));
      if (e.canceled) return;
      const delta = swipeStep(e.translationX, e.translationY, e.velocityX, rtl);
      if (delta) scheduleOnRN(step, delta);
    },
  });
  return { gesture, style };
}

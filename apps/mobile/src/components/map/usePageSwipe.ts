import { I18nManager } from 'react-native';
import { usePanGesture } from 'react-native-gesture-handler';
import { useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { motion } from '@/theme/tokens';
import { scheduleOnRN } from 'react-native-worklets';

export function swipeStep(x: number, y: number, vx: number, rtl: boolean) {
  'worklet';
  if (Math.abs(x) < 18 || Math.abs(x) < Math.abs(y) * 1.5) return 0;
  if (Math.abs(x) < 52 && Math.sign(x) * vx < 550) return 0;
  return (x < 0) !== rtl ? 1 : -1;
}

/** `turns`: a completed swipe carries the old text out the way the finger went and brings the
 *  new one in from the other side. The way out is about as long as React needs to change a
 *  line of text, so it is for the dock's summary, not for a whole month. */
const OUT_MS = 90;
const IN_MS = 180;
const TURN_PX = 16;
const FAINT = 0.15;

export function usePageSwipe(step: (delta: 1 | -1) => void, turns = false) {
  const rtl = I18nManager.isRTL;
  const reduced = useReducedMotion();
  const offset = useSharedValue(0);
  const ink = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ opacity: ink.get(), transform: [{ translateX: offset.get() }] }));
  const gesture = usePanGesture({
    activeOffsetX: [-16, 16],
    failOffsetY: [-10, 10],
    maxPointers: 1,
    onUpdate: e => {
      // Only a hint of travel. Keep controls within the glass card.
      if (!reduced) offset.set(12 * Math.tanh(e.translationX / 80));
    },
    onDeactivate: e => {
      const delta = e.canceled ? 0 : swipeStep(e.translationX, e.translationY, e.velocityX, rtl);
      if (delta) scheduleOnRN(step, delta);
      if (reduced) return;
      if (delta && turns) {
        const way = Math.sign(e.translationX);
        offset.set(withSequence(
          withTiming(way * TURN_PX, { duration: OUT_MS }),
          withTiming(-way * TURN_PX, { duration: 0 }),
          withSpring(0, motion.spring),
        ));
        ink.set(withSequence(withTiming(FAINT, { duration: OUT_MS }), withTiming(1, { duration: IN_MS })));
        return;
      }
      offset.set(withSpring(0, {
        ...motion.spring, velocity: e.canceled ? 0 : Math.max(-100, Math.min(100, e.velocityX * 0.1)),
      }));
    },
  });
  return { gesture, style };
}

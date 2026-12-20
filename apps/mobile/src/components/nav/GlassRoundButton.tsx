// Shared glass controls for the map, modal headers and lesson cards.
// Map buttons track the available width and text scale. Sheet and card controls
// keep a compact disc inside a larger touch target.
import type { ReactNode, Ref } from 'react';
import { Platform, Pressable, StyleSheet, type ViewInstance } from 'react-native';

import { shadow, space } from '@/theme/tokens';
import { GlassSurface } from '@/components/ui/GlassSurface';
import { type NavMetrics, NAV_SIDE_INSET, NAV_TOP_GAP } from './metrics';

interface ButtonProps {
  onPress: () => void;
  onAccessibilityEscape?: () => void;
  testID?: string;
  accessibilityLabel: string;
  accessibilityValue?: string;
  largeContentTitle?: string;
  children: ReactNode;
  /** Chrome tint painted over the native blur. Locks the colour against backdrop drift. */
  tint: string;
  /** Opacity of the tint alone; the native material and icons remain fully visible.
   * Reduce Transparency keeps the tint solid (handled by GlassSurface). */
  tintOpacity?: number;
  /** Hairline rim colour around the disc. */
  rim: string;
  /** Dims the disc and blocks the press — a control that can go stale within its own
   *  card (MapLessonCard's "Föregående exempel" on the first example) rather than one
   *  that opens or closes a screen, which is what every other caller uses this for. */
  disabled?: boolean;
  /** The pressable itself — for a caller that has to move screen-reader focus onto it
   *  (MapNav, when the disc beside this one leaves the screen). */
  ref?: Ref<ViewInstance>;
}

type Props = ButtonProps & (
  | { target: 'inline' | 'modal'; metrics?: never }
  | { target: 'nav' | 'navStart' | 'navEnd'; metrics: NavMetrics }
);

export function GlassRoundButton({
  onPress,
  onAccessibilityEscape,
  testID,
  accessibilityLabel,
  accessibilityValue,
  largeContentTitle,
  children,
  tint,
  tintOpacity,
  rim,
  target,
  metrics,
  disabled,
  ref,
}: Props) {
  const size = metrics?.disc ?? 36;
  const radius = size / 2;
  const spacing = target === 'navStart' ? { paddingEnd: metrics.gap / 2 }
    : target === 'navEnd' ? { paddingStart: metrics.gap / 2 }
    : target === 'nav' ? { paddingHorizontal: metrics.gap / 2 } : undefined;
  // Android builds one content description. Updating a label while removing
  // its value can leave the previous city's timetable in that description.
  const android = Platform.OS === 'android';
  return (
    <Pressable
      ref={ref}
      testID={testID}
      onAccessibilityEscape={onAccessibilityEscape}
      style={[styles.target, styles[target], spacing]}
      // Only lesson steps trigger haptics, handled by the caller.
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityShowsLargeContentViewer={Platform.OS === 'ios'}
      accessibilityLargeContentTitle={largeContentTitle ?? accessibilityLabel}
      accessibilityLabel={android && accessibilityValue ? `${accessibilityLabel}, ${accessibilityValue}` : accessibilityLabel}
      accessibilityValue={!android && accessibilityValue ? { text: accessibilityValue } : undefined}
      accessibilityState={disabled ? { disabled: true } : undefined}
    >
      {({ pressed }) => (
        <GlassSurface
          style={[
            styles.button,
            { width: size, height: size, borderRadius: radius, borderColor: rim },
            // Keep press feedback on platforms without interactive glass.
            pressed && styles.pressed,
            disabled && styles.disabled,
          ]}
          borderRadius={radius}
          interactive
          tint={tint}
          tintStyle={tintOpacity === undefined ? undefined : { opacity: tintOpacity }}
        >
          {children}
        </GlassSurface>
      )}
    </Pressable>
  );
}

// Each neighbour owns half the gap. Outside discs own the full edge inset.
const nav = { paddingTop: NAV_TOP_GAP, paddingBottom: space.sm };
const styles = StyleSheet.create({
  nav,
  navStart: { ...nav, paddingStart: NAV_SIDE_INSET },
  navEnd: { ...nav, paddingEnd: NAV_SIDE_INSET },
  target: { alignItems: 'center', justifyContent: 'center' },
  inline: { width: 48, height: 48 },
  modal: { height: 56, paddingHorizontal: space.lg },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    ...shadow.button,
  },
  pressed: { opacity: 0.6 },
  disabled: { opacity: 0.3 },
});

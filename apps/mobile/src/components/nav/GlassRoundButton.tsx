// The one round glass control — used on the map nav (Qibla compass, settings cog)
// and on the modal sheets (close X, back arrow). Every disc on every surface in the
// app reads as one family: same shape, same shadow, same native Liquid Glass on
// iOS 26+, same real native blur (expo-blur) everywhere else.
//
// Callers pick the colours: `tint` paints the chrome on top of the native blur so
// the surface's colour is decided here, not by what the OS sampled under the glass
// (which is how left and right discs ended up disagreeing at dawn on the map).
// Map controls use the shared sky surface with a lighter tint opacity, matching the
// collapsed prayer dock; modal bars use the OS palette's cardGlass / hairline.
import type { ReactNode, Ref } from 'react';
import { Platform, Pressable, StyleSheet, type ViewInstance } from 'react-native';

import { shadow, space } from '@/theme/tokens';
import { GlassSurface } from '@/components/ui/GlassSurface';
import { useNavMetrics, NAV_SIDE_INSET, NAV_TOP_GAP } from './metrics';

interface Props {
  onPress: () => void;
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
  /** Visible disc diameter in dp. */
  size?: number;
  /** Reserve a larger box for the press without scaling the glass or icon. */
  target: 'modal' | 'card' | 'nav' | 'navStart' | 'navEnd';
  /** Dims the disc and blocks the press — a control that can go stale within its own
   *  card (MapLessonCard's "Föregående exempel" on the first example) rather than one
   *  that opens or closes a screen, which is what every other caller uses this for. */
  disabled?: boolean;
  /** The pressable itself — for a caller that has to move screen-reader focus onto it
   *  (MapNav, when the disc beside this one leaves the screen). */
  ref?: Ref<ViewInstance>;
}

export function GlassRoundButton({
  onPress,
  accessibilityLabel,
  accessibilityValue,
  largeContentTitle,
  children,
  tint,
  tintOpacity,
  rim,
  size = 46,
  target,
  disabled,
  ref,
}: Props) {
  const radius = size / 2;
  const { gap } = useNavMetrics();
  const spacing = target === 'navStart' ? { paddingEnd: gap / 2 }
    : target === 'navEnd' ? { paddingStart: gap / 2 }
    : target === 'nav' ? { paddingHorizontal: gap / 2 } : undefined;
  // Android builds one content description. Updating a label while removing
  // its value can leave the previous city's timetable in that description.
  const android = Platform.OS === 'android';
  return (
    <Pressable
      ref={ref}
      style={[styles.target, styles[target], spacing]}
      // No haptic: every disc here is navigation chrome (open Qibla / Settings, modal
      // close ✕ / back ←). Routine transitions don't buzz — the screen change is the
      // feedback, and buzzing them all drains the signal value of the meaningful haptics
      // (e.g. the qibla lock, fired on the Qibla screen). See lib/haptics policy.
      // A caller that DOES want a tick (MapLessonCard's chevrons) fires its own, in the
      // onPress it hands us — this component still never does it internally.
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
            // The touch has to land visibly. `interactive` above only does anything on
            // iOS 26's Liquid Glass, so without this every disc in the app — compass,
            // cog, each modal ✕ / ←, the lesson chevrons — acknowledged nothing at all
            // on Android and older iOS: no press state, and no haptic either (by the
            // policy above). Same dimming the dock rows and the calendar already use.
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
const nav = { paddingHorizontal: space.xs, paddingTop: NAV_TOP_GAP, paddingBottom: space.sm };
const styles = StyleSheet.create({
  nav,
  navStart: { ...nav, paddingStart: NAV_SIDE_INSET },
  navEnd: { ...nav, paddingEnd: NAV_SIDE_INSET },
  target: { alignItems: 'center', justifyContent: 'center' },
  modal: { height: 56, paddingHorizontal: space.lg },
  card: { minWidth: 50, minHeight: 50 },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    ...shadow.button,
  },
  pressed: { opacity: 0.6 },
  disabled: { opacity: 0.3 },
});

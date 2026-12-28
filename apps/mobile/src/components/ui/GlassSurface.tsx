// The one glass primitive. On iOS 26+ it renders a native Liquid Glass surface
// (expo-glass-effect's GlassView, a UIVisualEffectView), on iOS < 26 expo-blur's BlurView.
//
// ANDROID GETS A SOLID CARD in the same colour. Its blur samples the view tree, and MapLibre
// draws on a surface outside it, so nothing blurred the map: the town names came through the
// open dock sharp, among its own words, and the blur was paid for on every frame all the same.
//
// Two design decisions worth knowing about:
//
// 1. `tint`. Native glass on both platforms samples the pixels behind the surface,
//    so an untinted glass over the map wash drifts in colour as the wash shifts —
//    which made the left compass disc and the right cog disc disagree at dawn
//    (different parts of Sweden under each, so the OS sampled different darkness
//    for each disc). Passing `tint` paints an absoluteFill chrome layer ON TOP of
//    the blur so the surface's colour is decided by the chrome (the active OS
//    palette's `cardGlass`), not by whatever pixel the OS sampled. The blur
//    texture survives as the underlying material; the colour is locked. Without
//    a tint the surface follows whatever's behind it (fine for halos / city
//    pills, not for the chrome surfaces — dock / nav discs).
//
// 2. `borderRadius`. iOS Liquid Glass (UIVisualEffectView) does NOT clip to an
//    ancestor's `overflow: hidden` reliably — the effect paints into its own layer
//    and the corners come out square or jagged. The fix is to put cornerRadius on
//    the glass layer itself; we apply `borderRadius` here on every layer (glass,
//    tint, outer wrapper) so the surface clips smoothly on both platforms.
import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
  type GlassStyle,
} from 'expo-glass-effect';
import { BlurView } from 'expo-blur';
import Animated from 'react-native-reanimated';
import { DOCK_TINT_OPACITY } from '@/lib/solar/palette';
import { useSkyGlass } from '@/theme/skyChrome';
import { type ComponentProps, type ReactNode, useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  Platform,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from 'react-native';

// Native capability is fixed for the process lifetime — resolve it once. We require BOTH:
// the runtime API actually exists (isGlassEffectAPIAvailable) AND the Liquid Glass design
// is active (isLiquidGlassAvailable). The API check matters because some iOS 26 beta builds
// ship without the underlying API and *crash* if a GlassView is mounted anyway (expo/expo
// #40911); Expo documents checking it before using GlassView.
export const LIQUID_GLASS = isGlassEffectAPIAvailable() && isLiquidGlassAvailable();

/** Cards on the map are solid here: see the top of the file. */
export const SOLID = Platform.OS === 'android';

// iOS can toggle Reduce Transparency while the app is open.
function useReduceTransparency(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    let mounted = true;
    // Guard on the function reference (not the returned Promise) so the boolean
    // conditional stays Promise-free; the .catch keeps it a handled, non-floating promise.
    if (AccessibilityInfo.isReduceTransparencyEnabled) {
      AccessibilityInfo.isReduceTransparencyEnabled()
        .then((v) => {
          if (mounted) setReduce(v);
        })
        .catch(() => {});
    }
    const sub = AccessibilityInfo.addEventListener?.('reduceTransparencyChanged', setReduce);
    return () => {
      mounted = false;
      sub?.remove();
    };
  }, []);
  return reduce;
}

// Keep the sky subscription at the paint layer. A time scrub changes this
// colour frequently, while the blur, icons, gestures and sensors stay put.
export const SKY_TINT = 'sky';

/** The tint's opacity on glass that rests over the map: the closed dock and the nav discs. */
export const RESTING_TINT = SOLID ? 1 : DOCK_TINT_OPACITY.collapsed;
/** …and on the open dock, whose rows need a firmer ground. */
export const OPEN_TINT = SOLID ? 1 : DOCK_TINT_OPACITY.expanded;

function SkyTint({ borderRadius, tintStyle }: Pick<Props, 'borderRadius' | 'tintStyle'>) {
  const { surface } = useSkyGlass();
  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { borderRadius, backgroundColor: surface }, tintStyle]}
    />
  );
}

type Props = {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Corner radius applied to the native glass layer itself, the tint layer, and the
   * wrapper — so iOS Liquid Glass clips its own layer (it doesn't honour ancestor
   * `overflow: hidden`). Defaults to 0 (square). */
  borderRadius?: number;
  /** Glass material on iOS 26+. 'regular' is the frosted default; 'clear' is lighter. */
  glassEffectStyle?: GlassStyle;
  /** iOS 26+: lets the glass react to touches/scrolls beneath it. */
  interactive?: boolean;
} & (
  | {
      /**
       * Chrome tint painted ON TOP of the native blur (absoluteFill). Pass the active OS
       * palette's `cardGlass` so the surface's visible colour is decided by the chrome,
       * not by what the OS sampled under the glass — the only way to keep cog and compass
       * identical when the wash beneath them differs.
       */
      tint: string;
      /** Style the tint independently of the native material (for example, gesture-driven
       * opacity). Ignored with Reduce Transparency so the backing stays fully visible. */
      tintStyle?: ComponentProps<typeof Animated.View>['style'];
    }
  | { tint?: never; tintStyle?: never }
);

export function GlassSurface({
  children,
  style,
  borderRadius = 0,
  glassEffectStyle = 'regular',
  interactive = false,
  tint,
  tintStyle,
}: Props) {
  const reduce = useReduceTransparency();
  const radius = { borderRadius };

  // The native material layer, or nothing. Reduce Transparency drops it entirely and
  // lets the chrome `tint` stand alone as a solid fill: the chrome passes `cardGlass`
  // (~0.90 alpha), so the solid is near-opaque and far more legible than a blurred
  // surface. Decorative surfaces with no `tint` (halos / pills) then render nothing of
  // their own, which is the right answer — they were pure material.
  let material: ReactNode = null;
  if (!reduce && !SOLID) {
    material = LIQUID_GLASS ? (
      <GlassView
        style={[StyleSheet.absoluteFill, radius]}
        glassEffectStyle={glassEffectStyle}
        isInteractive={interactive}
      />
    ) : (
      // BlurView with a `default` tint so the blur itself is colour-neutral — the chrome
      // tint below provides the warmth/coolness. Intensity 40 is a real blurred backdrop
      // without going opaque.
      <BlurView
        style={[StyleSheet.absoluteFill, radius]}
        tint="default"
        intensity={40}
      />
    );
  }

  return (
    <View style={[style, radius, styles.clip]}>
      {material}
      {tint === SKY_TINT ? (
        <SkyTint borderRadius={borderRadius} tintStyle={reduce ? undefined : tintStyle} />
      ) : tint ? (
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, radius, { backgroundColor: tint }, !reduce && tintStyle]}
        />
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
});

// The bar at the top of every modal/sheet screen — Qibla, Inställningar, Om.
// Lifted out of the three call-sites where each had drifted its own padding and
// icon size, so the three sibling sheets read as one family.
//
// The close / back control is a SMALL Liquid Glass disc, the same family as the
// map's nav discs (compass + cog) — same material on iOS 26+ (native Liquid Glass),
// real native blur on every other device (expo-blur). The disc is OS-themed
// (cardGlass + hairline from useColors), not sun-driven, because it lives over the
// sheet's content surface (not the map). The pressable covers the full height of
// the bar and reaches the outside edge, with the disc inset by 16 dp as before.
//
// Variants:
//   • 'close' (✕ on the right) — top-level sheets that dismiss back to the map.
//   • 'back'  (← on the left)  — pushed pages inside a sheet (e.g. Om inside Settings).
//
// router.back() fails silently when there is no entry to pop (cold-start / deep link
// straight into a sheet); `fallback` is the route to fall back to so the control
// never dead-ends.
import { useRouter } from 'expo-router';
import type { Href } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { space, type } from '@/theme/tokens';
import { useColors } from '@/theme/useColors';

import { GlassRoundButton } from '@/components/nav/GlassRoundButton';
import { Icon } from './Icon';

interface Props {
  variant: 'close' | 'back';
  /** Route to navigate to when there is no history to pop. */
  fallback: Href;
  onClose?: () => void;
}

export function ModalBar({ variant, fallback, onClose }: Props) {
  const router = useRouter();
  const c = useColors();
  const isClose = variant === 'close';
  return (
    <View style={[styles.bar, isClose ? styles.barClose : styles.barBack]}>
      <GlassRoundButton
        size={38}
        target="modal"
        tint={c.cardGlass}
        rim={c.hairline}
        accessibilityLabel={isClose ? 'Stäng' : 'Tillbaka'}
        onPress={onClose ?? (() => (router.canGoBack() ? router.back() : router.replace(fallback)))}
      >
        <Icon name={isClose ? 'close' : 'back'} size={24} color={isClose ? c.ink : c.inkMuted} />
      </GlassRoundButton>
    </View>
  );
}

/** Shared title below the fixed bar, inside the screen’s content gutters. */
export function ModalTitle({ children }: { children: string }) {
  const c = useColors();
  return <Text accessibilityRole="header" style={[styles.title, { color: c.ink }]}>{children}</Text>;
}

const styles = StyleSheet.create({
  title: { ...type.title, marginBottom: space.xl, marginTop: space.xs },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  barClose: { justifyContent: 'flex-end' },
  barBack: { justifyContent: 'flex-start' },
});

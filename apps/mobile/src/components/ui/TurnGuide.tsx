import { StyleSheet, Text, View } from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle } from 'react-native-reanimated';

import { AIM_TURN_AROUND, type AimTurn, type TurnDir } from '@/lib/aim';
import { mono, type Palette, space, type } from '@/theme/tokens';
import { Icon } from './Icon';
import { TURN_CUES } from './turnCues';
import { useSteadyAnnouncement } from './useSteadyAnnouncement';

// Rotate a clipped semicircle into the opposite half of the dial. The rim
// follows the same eased heading as the needle, including across north.
// No second animation or per-frame React updates.
export function TurnArc({ size, bearing, rotation, side, color }: {
  size: number;
  bearing: number;
  rotation: SharedValue<number>;
  side: Exclude<TurnDir, 'around'>;
  color: string;
}) {
  const diameter = size + 12;
  const r = diameter / 2;
  const sweep = useAnimatedStyle(() => {
    const delta = ((bearing - rotation.get()) % 360 + 540) % 360 - 180;
    const angle = side === 'right' ? delta : -delta;
    return { transform: [{ rotate: `${angle > 0 && angle < AIM_TURN_AROUND ? angle : 0}deg` }] };
  });
  return (
    <View pointerEvents="none" style={[styles.rim, side === 'left' && styles.mirror]}>
      <View style={[styles.clip, { left: r, width: r, height: diameter }]}>
        <Animated.View style={[{ left: -r, width: diameter, height: diameter }, sweep]}>
          <View style={[styles.clip, { width: r, height: diameter }]}>
            <View style={{ width: diameter, height: diameter, borderRadius: r, borderWidth: 3, borderColor: color }} />
          </View>
        </Animated.View>
      </View>
    </View>
  );
}

// Only the direction changes the polite live region. The degree count can
// change ten times a second and is available separately on demand.
export function TurnReadout({ turn, aligned, near, lockLabel, reading, compact, c }: {
  turn: AimTurn;
  aligned: boolean;
  near: boolean;
  lockLabel: string;
  reading: string;
  compact?: boolean;
  c: Palette;
}) {
  const color = aligned || near ? c.highlightText : c.accent;
  const size = compact ? 26 : 38;
  const cue = TURN_CUES[turn.dir];
  const right = !aligned && turn.dir === 'right';
  const around = !aligned && turn.dir === 'around';
  // The screens say the lock themselves, at the moment it happens.
  useSteadyAnnouncement(aligned ? null : cue.text);
  return (
    <View style={[styles.row, right && styles.reverse]}>
      <View accessible accessibilityRole="text" accessibilityLiveRegion="polite"
        accessibilityLabel={aligned ? lockLabel : cue.text}
        style={{ width: size, height: size }}>
        <Icon name={aligned ? 'checkCircle' : cue.icon} size={size} color={color}
          accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
      </View>
      <Text accessibilityLabel={reading} maxFontSizeMultiplier={1.6} numberOfLines={1} adjustsFontSizeToFit
        style={[compact ? type.title : type.readout, mono, styles.value, { color: aligned ? color : c.ink }]}>
        {turn.deg}°
      </Text>
      {around && <Icon name="rotateRight" size={size} color={color}
        accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', direction: 'ltr', alignItems: 'center', justifyContent: 'center', gap: space.sm },
  reverse: { flexDirection: 'row-reverse' },
  value: { flexShrink: 1 },
  rim: { position: 'absolute', top: -6, left: -6, right: -6, bottom: -6 },
  mirror: { transform: [{ scaleX: -1 }] },
  clip: { position: 'absolute', overflow: 'hidden' },
});

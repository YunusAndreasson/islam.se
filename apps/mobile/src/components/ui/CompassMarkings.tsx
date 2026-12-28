import { StyleSheet, Text, View } from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle } from 'react-native-reanimated';

import { type makeDialStyles, rotate as rot } from '@/theme/dial';

/** Cardinal points, Swedish — "O" for east, the convention SMHI and Swedish charts use.
 *  The same four letters the qibla rose carries, deliberately. */
const CARDINALS: readonly { deg: number; label: string }[] = [
  { deg: 0, label: 'N' },
  { deg: 90, label: 'O' },
  { deg: 180, label: 'S' },
  { deg: 270, label: 'V' },
];
const TICKS = Array.from({ length: 24 }, (_, i) => i * 15);

// Freeze both transforms together when heading is unavailable. Otherwise the
// letters and Moon would keep rotating inside a stationary compass.
export function useRoseRotation(rotation: SharedValue<number>, live: boolean) {
  const roseStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${live ? -rotation.get() : 0}deg` }] }));
  const counterRoseStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${live ? rotation.get() : 0}deg` }] }));
  return { roseStyle, counterRoseStyle };
}

export function CompassMarkings({ styles, counterRoseStyle }: {
  styles: ReturnType<typeof makeDialStyles>;
  counterRoseStyle: ReturnType<typeof useRoseRotation>['counterRoseStyle'];
}) {
  return (
    <>
      {TICKS.map((deg) => (
        <View key={`t${deg}`} style={[StyleSheet.absoluteFill, rot(deg)]} pointerEvents="none">
          <View style={styles.tickSlot}>
            <View style={deg % 90 === 0 ? styles.tickMajor : styles.tickMinor} />
          </View>
        </View>
      ))}
      {CARDINALS.map((card) => (
        <View key={card.label} style={[StyleSheet.absoluteFill, rot(card.deg)]} pointerEvents="none">
          <Animated.View style={[styles.cardinalSlot, counterRoseStyle]}>
            <Text style={[styles.cardinal, card.label === 'N' && styles.cardinalN, rot(-card.deg)]}>
              {card.label}
            </Text>
          </Animated.View>
        </View>
      ))}
    </>
  );
}

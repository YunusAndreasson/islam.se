// The first run's one foreground surface.
//
// Everything the first run says, it says here: a sheet of the app's paper rising from the
// bottom edge over the live map. It is one object for the whole run and only its height
// changes: low while the map is the subject (the place, the line), full while the reader is
// deciding something (the town list, reminders, the widget). Nothing is presented over it
// and nothing replaces it, so there is never a second place to look.
//
// Its top row is the run's whole navigation: back, the four-part progress mark, and the way
// past the current beat.
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, Extrapolation, FadeIn, interpolate, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import type { Beat } from '@/lib/first-run-flow';
import { touchTarget } from '@/theme/touch';
import { dim, motion, shadow, space } from '@/theme/tokens';
import { useColors } from '@/theme/useColors';
import { useReadingColumn } from '@/theme/window-layout';

import { BeatProgress } from './parts';

/** The sheet's corner. Larger than a card's (radius.xl): it is the edge of a page, not a
 *  control floating on one. */
const CORNER = 28;
const CHROME = touchTarget + space.sm;
const LOWERING_PAUSE = 120;
/** The bar's one label has a third of a narrow sheet beside the progress marks; past this
 *  size »Hoppa över« breaks in two. Bars cap their text on both platforms. */
const CHROME_TEXT_LIMIT = 1.15;
/** How far above its landing, as a share of the tallest sheet, content starts and finishes showing. */
const REVEAL_FAR = 0.3;
const REVEAL_NEAR = 0.1;
/** Decelerate into place: the sheet arrives, it does not bounce. */
const EASE = Easing.bezier(0.2, 0, 0, 1);

export function FirstRunSurface({ beat, view, fill, onBack, skip, onHeight, children }: {
  beat: Beat;
  /** Names what is on the surface. A change fades the new content in. */
  view: string;
  /** Take the whole height. Otherwise the surface is as tall as its content. */
  fill: boolean;
  onBack?: () => void;
  skip?: { label: string; onPress: () => void };
  /** The height the map should keep clear, reported only while the surface is low. */
  onHeight: (height: number) => void;
  children: ReactNode;
}) {
  const c = useColors();
  const column = useReadingColumn();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const still = useReducedMotion();
  // The content's height belongs to the view it was measured on. A new view is not sized by
  // the last one's: until its own measure arrives the surface stays where it is, or it would
  // first travel to the old height and then correct itself (seen coming down from the town
  // list onto a taller beat, with the button under the screen's edge for a moment).
  const [measured, setMeasured] = useState({ view, height: 0 });
  const content = measured.view === view ? measured.height : 0;
  const bottom = Math.max(insets.bottom, space.md) + space.md;
  const tallest = windowHeight - insets.top - space.sm;
  const natural = content ? Math.min(tallest, CHROME + content + bottom) : 0;
  const target = fill ? tallest : natural;
  const height = useSharedValue(0);

  const filled = useRef(fill);
  useEffect(() => {
    if (!target) return;
    // Coming down off the whole screen uncovers a map that is, in that same moment, taking a
    // new style. A beat's pause lets that happen under the sheet, so the descent starts on a
    // frame that can be drawn instead of being cut short by one that could not.
    const lowering = filled.current && !fill;
    filled.current = fill;
    const move = withTiming(target, { duration: motion.slow, easing: EASE });
    // The first height is where the sheet IS; only a change of beat is a movement.
    height.set(height.get() === 0 || still ? target : lowering ? withDelay(LOWERING_PAUSE, move) : move);
  }, [target, fill, still, height]);
  useEffect(() => {
    if (!fill && natural) onHeight(natural);
  }, [fill, natural, onHeight]);

  const sized = useAnimatedStyle(() => ({ height: height.get(), opacity: height.get() ? 1 : 0 }));
  // Content shows once the sheet is near where it will land. Coming down off the whole screen
  // (a town was picked in the list) the new beat would otherwise sit at the top of an empty
  // page and ride it down, which reads as a layout being corrected. Read off the sheet's own
  // height, so the two cannot drift apart however late the first measure comes (a new town's
  // lines are traced in that same moment). An ordinary change of beat never stands this far
  // above its landing and is left alone.
  const revealed = useAnimatedStyle(() => {
    if (fill) return { opacity: 1 };
    const h = height.get();
    if (!natural) return { opacity: h > tallest * 0.6 ? 0 : 1 };
    return { opacity: interpolate(h - natural, [tallest * REVEAL_NEAR, tallest * REVEAL_FAR], [1, 0], Extrapolation.CLAMP) };
  });
  const body = (
    <Animated.View key={view} entering={still ? undefined : FadeIn.duration(motion.base).delay(60)} style={styles.body}>
      <Animated.View style={[styles.body, revealed]}>
      {fill ? children : (
        <ScrollView
          bounces={false}
          // Only a beat too tall for the screen scrolls (small phone, large text); its bar
          // is then the one sign that the button is further down.
          showsVerticalScrollIndicator={natural >= tallest}
          persistentScrollbar
          keyboardShouldPersistTaps="handled"
          scrollEnabled={natural >= tallest}
          onContentSizeChange={(_, h) => setMeasured({ view, height: Math.ceil(h) })}
        >
          {children}
        </ScrollView>
      )}
      </Animated.View>
    </Animated.View>
  );

  return (
    <Animated.View
      testID="first-run-surface"
      style={[styles.sheet, { backgroundColor: c.paper, borderColor: c.hairline }, sized]}
    >
      <View style={[styles.page, column, { paddingBottom: fill ? 0 : bottom }]}>
        <View style={styles.chrome}>
          <View style={styles.side}>
            {onBack && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Tillbaka"
                hitSlop={space.xs}
                onPress={onBack}
                style={({ pressed }) => [styles.back, pressed && dim.pressed]}
              >
                <Icon name="back" size={22} color={c.ink} />
              </Pressable>
            )}
          </View>
          <BeatProgress beat={beat} />
          <View style={[styles.side, styles.end]}>
            {skip && <Button tone="plain" label={skip.label} onPress={skip.onPress} maxScale={CHROME_TEXT_LIMIT} />}
          </View>
        </View>
        {body}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute', left: 0, right: 0, bottom: 0, overflow: 'hidden',
    borderTopLeftRadius: CORNER, borderTopRightRadius: CORNER, borderTopWidth: StyleSheet.hairlineWidth,
    ...shadow.card, shadowOffset: { width: 0, height: -4 },
  },
  page: { flex: 1, paddingHorizontal: space.xl },
  chrome: { height: CHROME, flexDirection: 'row', alignItems: 'center', paddingTop: space.xs },
  side: { flex: 1, flexDirection: 'row' },
  end: { justifyContent: 'flex-end' },
  back: { width: touchTarget, height: touchTarget, marginLeft: -space.md, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1 },
});

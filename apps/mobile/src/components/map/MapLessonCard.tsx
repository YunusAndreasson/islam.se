// The map lesson — a bottom card that steps through a few real moments on the actual map
// to teach what the sweeping prayer-time lines mean. Shown once, in place of PrayerDock,
// on the one landing right after onboarding finishes (see lib/intro-context's
// mapLessonPending). Same visual family as MosqueCard/LocationHint (GlassSurface, round
// close disc, slide up/down).
//
// The stepper chevrons deliberately use the SAME GlassRoundButton as the close X beside
// them, not PrayerDock's bare-icon DayChevron — this card is the one first-impression
// surface where nobody has learned yet that the icon alone means "tap me", so all three
// controls in the header/stepper row read as one obviously-tappable family instead of one
// clear button (the X) and two quiet ones.
//
// WHAT THE CARD HOLDS, AND WHY SO LITTLE (2026-09-19, user: "too much and confusing … the
// user never seen a map with prayer times before"). The reader is looking at something new:
// a map with moving coloured lines, pills on them, a dashed boundary. The card's job is to
// say ONE thing about it per example, so it holds exactly three: WHEN the map is showing (the
// caption — needed, because it is not now), the one sentence, and the stepper. Two things
// left it:
//   - The six-colour legend (PrayerLegend). Every line on screen already carries a pill with
//     its prayer's name, so the legend named the same lines a second time — plus four that
//     were not on screen at all, as six transliterated Arabic names in a row. It stays in
//     Vanliga frågor, where a reader looks a colour up on purpose.
//   - "Maghrib i Stockholm" from the caption. It explained why the example sits at that
//     minute, which is the builder's reason, not the reader's; to someone new it was a
//     prayer, a city and a clock time to hold before the sentence even started. The caption
//     is now just the moment: "15 juni kl. 22:13".
//
// Purely presentational: bonetider.tsx owns which example is showing (it needs the index
// itself, to build the demoFrame that feeds the map's own overlay while this card is up)
// and dismissal — there is no autoplay, so every example on screen is one the user tapped
// to. This component only renders what it's handed and reports taps upward.
import { useCardInsets } from '@/theme/window-layout';
import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown, useReducedMotion } from 'react-native-reanimated';

import { GlassRoundButton } from '@/components/nav/GlassRoundButton';
import { GlassSurface } from '@/components/ui/GlassSurface';
import { Icon } from '@/components/ui/Icon';
import { hapticSelection } from '@/lib/haptics';
import { motion, type Palette, radius, shadow, space, type } from '@/theme/tokens';
import { useSkyGlass } from '@/theme/skyChrome';
import { useColors } from '@/theme/useColors';

interface Props {
  fact: string;
  /** "15 juni" */
  monthLabel: string;
  /** "22:13" — the instant on show (Maghrib in Stockholm, which the card no longer says). */
  timeLabel: string;
  index: number;
  total: number;
  atStart: boolean;
  atEnd: boolean;
  onPrev: () => void;
  onNext: () => void;
  /** Always available — "every step can be skipped" applies here too. Also what the
   *  last example's forward control calls, so reaching the end and bailing early land
   *  in the same place. */
  onDismiss: () => void;
  /** Distance in dp from the screen bottom — the same slot PrayerDock occupies. */
  bottom: number;
}

export function MapLessonCard({
  fact,
  monthLabel,
  timeLabel,
  index,
  total,
  atStart,
  atEnd,
  onPrev,
  onNext,
  onDismiss,
  bottom,
}: Props) {
  const cardInsets = useCardInsets(space.lg);
  const c = useColors();
  const sky = useSkyGlass();
  const styles = useMemo(() => makeStyles(c), [c]);
  const reduceMotion = useReducedMotion();

  return (
    <Animated.View
      // A quiet slide-up on open / down on dismiss; skipped under Reduce Motion — same
      // as MosqueCard.
      entering={reduceMotion ? undefined : FadeInDown.duration(motion.base)}
      exiting={reduceMotion ? undefined : FadeOutDown.duration(motion.fast)}
      style={[styles.wrap, cardInsets, { bottom }]}
      pointerEvents="box-none"
    >
      <GlassSurface style={styles.card} borderRadius={radius.xl} tint={sky.cardGlass}>
        <View style={styles.header}>
          <Text style={styles.caption}>
            {monthLabel} kl. {timeLabel}
          </Text>
          <GlassRoundButton
            onPress={onDismiss}
            // "Stäng", not "Hoppa över" — every other X in the app (MosqueCard,
            // LocationHint, NotificationHint) says "Stäng", and a screen reader user who
            // has learned that mapping elsewhere should not hit a different word here for
            // the identical icon. The ACTION is a skip; the LABEL matches the glyph.
            accessibilityLabel="Stäng"
            tint={sky.cardGlass}
            rim={c.hairline}
            size={34}
            target="card"
          >
            <Icon name="close" size={18} color={c.inkMuted} />
          </GlassRoundButton>
        </View>

        <Text
          style={styles.fact}
          accessibilityLiveRegion="polite"
          accessibilityLabel={`Exempel ${index + 1} av ${total}: ${fact}`}
        >
          {fact}
        </Text>

        <View style={styles.stepper}>
          <GlassRoundButton
            onPress={() => {
              hapticSelection();
              onPrev();
            }}
            disabled={atStart}
            accessibilityLabel="Föregående exempel"
            tint={sky.cardGlass}
            rim={c.hairline}
            size={34}
            target="card"
          >
            <Icon name="chevronLeft" size={20} color={c.accent} />
          </GlassRoundButton>

          {/* Small step dots — decorative only: the fact text's own accessibilityLabel
              above already carries "Exempel X av Y" for a screen reader, so this is hidden
              from it rather than read out as "circle circle". (The wizard's own progress
              indicator, IntroMarkProgress, moved to the app's mark split into wedges —
              this card's own three-step sequence stays simple dots.) */}
          <View style={styles.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {Array.from({ length: total }, (_, i) => (
              <View key={i} style={[styles.dot, i === index && styles.dotOn]} />
            ))}
          </View>

          <GlassRoundButton
            onPress={() => {
              // The last press closes the card: a dismissal, so only the steps tick.
              if (atEnd) onDismiss();
              else {
                hapticSelection();
                onNext();
              }
            }}
            accessibilityLabel={atEnd ? 'Klart' : 'Nästa exempel'}
            tint={sky.cardGlass}
            rim={c.hairline}
            size={34}
            target="card"
          >
            <Icon name={atEnd ? 'check' : 'chevronRight'} size={20} color={c.accent} />
          </GlassRoundButton>
        </View>
      </GlassSurface>
    </Animated.View>
  );
}

function makeStyles(c: Palette) {
  return StyleSheet.create({
    // Floats above the safe area, inset from the screen edges — a callout, not a bar
    // welded to the bottom. box-none on the wrapper so taps outside the card reach the
    // map (the same convention MosqueCard/LocationHint use).
    wrap: {
      position: 'absolute',
    },
    card: {
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.hairline,
      padding: space.lg,
      gap: space.md,
      ...shadow.card,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: space.md,
    },
    caption: {
      ...type.caption,
      flex: 1,
      color: c.inkMuted,
      // Tabular figures so the clock doesn't jitter the caption's width example to
      // example.
      fontVariant: ['tabular-nums'],
    },
    stepper: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: space.sm,
    },
    fact: { ...type.body, color: c.ink, textAlign: 'center' },
    dots: {
      flexDirection: 'row',
      justifyContent: 'center',
      gap: space.sm,
    },
    dot: { width: 7, height: 7, borderRadius: radius.round, backgroundColor: c.track },
    dotOn: { backgroundColor: c.accent },
  });
}

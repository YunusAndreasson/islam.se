// The almanac — everything the ephemeris knows about tonight and the weeks around it, on the
// other side of one tap.
//
// WHY IT IS A DOOR AND NOT A LIST. The readout under the dial used to print every note the
// almanac produced: moonrise and moonset, the next full and new moon, an eclipse up to four
// months out, the crescent forecast, and the calendar-versus-sky observation. Five rows on a
// good day, stacked under a hero numeral, a status pill and a phase line — on the one screen
// whose whole argument is a single drawing of the Moon. Every one of those sentences is true
// and none of them is what the reader came for, which is exactly the case progressive
// disclosure was named for: the answer stays on the surface, the reference moves one tap
// away, and nothing is deleted.
//
// What still reaches the surface is decided in lib/moon/readout by the note's `tier` — the
// night the reader is standing in, and anything that asks them to do something tonight. This
// sheet shows the WHOLE list in the almanac's own order, including those rows, because a
// door that hides what you already saw is a door you cannot trust.
//
// A BOTTOM CARD, not the month sheet's full-screen overlay, and not an inline reveal. Inline
// was the first instinct and it is wrong here: the dial is sized from the room the readout
// leaves it, so unfolding four rows in the flow would have shrunk the instrument by a third
// every time someone opened this — the very jump this pass exists to remove. An overlay
// reflows nothing at all.
import { touchTarget } from '@/theme/touch';
import { useCardInsets } from '@/theme/window-layout';
import { useEffect, useMemo, useRef } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, StyleSheet, Text, type TextInstance, View } from 'react-native';
import Animated, { FadeIn, FadeOut, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MoonNoteRow } from '@/components/moon/MoonNoteRow';
import { useMoonInk } from '@/components/moon/moonInk';
import { GlassSurface } from '@/components/ui/GlassSurface';
import { MOON_SECTIONS, type MoonNote } from '@/lib/moon/readout';
import { dim, mono, motion, type Palette, radius, shadow, space, type } from '@/theme/tokens';

export function MoonAlmanacSheet({
  notes,
  facts,
  onAction,
  onClose,
  c,
}: {
  notes: readonly MoonNote[];
  /** "73 % belyst · 9 dygn gammal" — the numbers behind the phase name the screen prints. */
  facts: string;
  onAction: () => void;
  onClose: () => void;
  c: Palette;
}) {
  const styles = useMemo(() => makeStyles(c), [c]);
  // Read here, not inherited: this card is absolutely positioned, and an absolutely
  // positioned child gets none of the padding its SafeAreaView parent applies.
  const insets = useSafeAreaInsets();
  const ink = useMoonInk();
  const reduceMotion = useReducedMotion();
  const sections = MOON_SECTIONS.flatMap((title) => {
    const own = notes.filter((note) => note.section === title);
    return own.length ? [{ title, notes: own }] : [];
  });

  // The button that opened this card is hidden in the same moment, so a screen reader would
  // otherwise be left on nothing.
  const heading = useRef<TextInstance>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (heading.current) AccessibilityInfo.sendAccessibilityEvent(heading.current, 'focus');
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  // ⚠️ THE CARD IS BOTTOM-ANCHORED AND SIZED BY ITS CONTENT, WHICH IS ONLY SAFE WITH A CEILING.
  // With `bottom` set and no `top`, an over-tall card grows UPWARD past the top of the
  // screen and is clipped there — taking the title and the first rows with it, and leaving
  // nothing to scroll to reach them. Two to three rows is the ordinary day, but the day a
  // hilāl, an eclipse and the calendar drift are all live it is five, some of them wrapping,
  // and Dynamic Type multiplies the lot. Keep content sizing with a ceiling and the rows
  // scrolling inside it once they reach it. The ceiling is the frame's own height, not the
  // window's: the native header above this screen takes room that no inset reports.
  const cardInsets = useCardInsets(space.md);
  const bottom = Math.max(space.lg, insets.bottom + space.sm);

  return (
    <Animated.View
      entering={reduceMotion ? undefined : FadeIn.duration(motion.quick)}
      exiting={reduceMotion ? undefined : FadeOut.duration(motion.quick)}
      style={StyleSheet.absoluteFill}
      accessibilityViewIsModal
      onAccessibilityEscape={onClose}
    >
      {/* Tap-outside-to-close, for a thumb. Hidden from assistive tech: a full-screen
          invisible button ahead of the rows is a trap for a screen reader, and the explicit
          "Stäng" below is the way out that gets announced. */}
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={onClose}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
      {/* OPAQUE, for the reason the month sheet is: this covers the readout, and at any
          translucency the hero numeral and the phase line read straight through the rows. */}
      <View pointerEvents="box-none" testID="almanac-frame"
        style={[styles.frame, { paddingHorizontal: cardInsets.left, paddingBottom: bottom }]}>
      <GlassSurface
        style={styles.sheet}
        borderRadius={radius.xl}
        tint={c.surface}
      >
        <Text ref={heading} accessibilityRole="header" style={styles.title}>Månens detaljer</Text>
        {/* The title and the way out stay put; only the rows move. */}
        <ScrollView style={styles.rows} contentContainerStyle={styles.rowsContent}>
          <View style={styles.section}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>Fas</Text>
            <Text style={styles.facts}>{facts}</Text>
          </View>
          {sections.map((section) => (
            <View key={section.title} style={styles.section}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>{section.title}</Text>
              <View style={styles.sectionRows}>
                {section.notes.map((note) => (
                  <MoonNoteRow
                    key={note.text}
                    note={note}
                    ink={ink}
                    c={c}
                    listed
                    // Only the drift row is a door in here. The tonight row IS a door on the
                    // screen — it is what opened this — and repeating that would send the reader
                    // in a circle.
                    onPress={note.action ? onAction : undefined}
                    hint="Öppnar Inställningar."
                  />
                ))}
              </View>
            </View>
          ))}
        </ScrollView>
        {/* NO CAVEAT HERE. A draft of this card closed with "Månaden börjar när nymånen ses
            – följ din moské", which is the month sheet's line, said a second time, two taps
            apart, over a list of moonrise times it is not even about. The month sheet says
            it once because that is the surface that draws the days; repeating it here would
            only teach the reader to stop reading it. */}
        <Pressable
          // Dismissal — no haptic (lib/haptics policy).
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Stäng månens detaljer"
          style={({ pressed }) => [styles.close, pressed && dim.pressed]}
        >
          <Text style={styles.closeText}>Stäng</Text>
        </Pressable>
      </GlassSurface>
      </View>
    </Animated.View>
  );
}

function makeStyles(c: Palette) {
  return StyleSheet.create({
    // Bottom-anchored and sized by its content — there are between two and five rows in
    // here, and a card that reserved a screenful for them would be a worse answer than the
    // list it replaced.
    frame: { ...StyleSheet.absoluteFill, justifyContent: 'flex-end', paddingTop: space.lg },
    sheet: {
      flexShrink: 1,
      borderRadius: radius.xl,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.hairline,
      padding: space.lg,
      overflow: 'hidden',
      ...shadow.card,
    },
    title: { ...type.subhead, color: c.ink },
    facts: { ...type.caption, color: c.inkMuted, ...mono },
    // `flexShrink` is what lets the ceiling above bite: without it the ScrollView reports
    // its full content height and pushes the card open again, ceiling or no ceiling.
    rows: { flexShrink: 1, marginTop: space.md, marginBottom: space.sm },
    rowsContent: { gap: space.md, paddingBottom: space.xs },
    section: { gap: space.xs },
    sectionTitle: { ...type.label, color: c.ink },
    sectionRows: { gap: space.xs },
    close: { alignSelf: 'center', minHeight: touchTarget, justifyContent: 'center', paddingHorizontal: space.lg, marginTop: space.xs },
    closeText: { ...type.bodyStrong, color: c.accent },
  });
}

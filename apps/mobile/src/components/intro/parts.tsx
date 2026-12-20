// The first run's own small vocabulary: one button in three weights, the four-part progress
// mark, and the two text voices every beat is written in. Kept in one file so that the four
// beats cannot drift apart: a beat composes these and adds nothing of its own to the list.
import { type ReactNode, useEffect } from 'react';
import { AccessibilityInfo, ActivityIndicator, Platform, Pressable, type StyleProp, StyleSheet, Text, type TextStyle, View, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/components/ui/Icon';
import { BEATS, type Beat, beatIndex } from '@/lib/first-run-flow';
import { touchTarget } from '@/theme/touch';
import { radius, space, type } from '@/theme/tokens';
import { useColors } from '@/theme/useColors';

/**
 * `filled` is the beat's one answer and appears once per beat. `second` is another real answer
 * of the same kind (search for a town instead of using the position): the same weight of
 * type with nothing drawn around it. `plain` is a way to something smaller: a link, a retry,
 * a way out to the system's settings. `quiet` is a fact that happens to be tappable.
 */
export function IntroButton({ label, onPress, tone = 'filled', icon, trailingIcon, disabled, busy, accessibilityHint, maxScale, style }: {
  label: string; onPress: () => void; tone?: 'filled' | 'second' | 'plain' | 'quiet';
  icon?: IconName; trailingIcon?: IconName; disabled?: boolean; busy?: boolean; accessibilityHint?: string;
  /** A ceiling on the label's text scaling, for a label in a bar that cannot grow. */
  maxScale?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const c = useColors();
  const color = tone === 'filled' ? c.onAccent : tone === 'quiet' ? c.inkMuted : c.accent;
  const solid = tone === 'filled' || tone === 'second';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        solid ? styles.solid : styles.plain,
        tone === 'second' && styles.second,
        tone === 'filled' && { backgroundColor: c.accent },
        (disabled || busy) && styles.dimmed,
        pressed && (tone === 'filled' ? styles.pressedFilled : styles.pressed),
        style,
      ]}
    >
      {busy
        ? <ActivityIndicator size="small" color={color} />
        : icon && <Icon name={icon} size={tone === 'quiet' ? 16 : 20} color={color} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />}
      <Text maxFontSizeMultiplier={maxScale} numberOfLines={maxScale ? 1 : undefined} style={[solid ? type.bodyStrong : tone === 'quiet' ? type.footnote : type.callout, styles.label, { color }]}>{label}</Text>
      {trailingIcon && <Icon name={trailingIcon} size={tone === 'quiet' ? 14 : 18} color={color} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />}
    </Pressable>
  );
}

/** Four short strokes, the ones up to and including this beat inked. Read out as "Steg 2 av 4". */
export function BeatProgress({ beat }: { beat: Beat }) {
  const c = useColors();
  const at = beatIndex(beat);
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={`Steg ${at + 1} av ${BEATS.length}`}
      style={styles.progress}
    >
      {BEATS.map((name, index) => (
        <View key={name} style={[styles.stroke, { backgroundColor: index <= at ? c.accent : c.track }]} />
      ))}
    </View>
  );
}

/** The serif line that names a beat. `compact` is for a surface that shares the screen with
 *  the map and must stay low. */
export function BeatTitle({ children, compact, style }: { children: ReactNode; compact?: boolean; style?: StyleProp<TextStyle> }) {
  const c = useColors();
  return <Text accessibilityRole="header" style={[compact ? type.introCompact : type.introTitle, { color: c.ink }, style]}>{children}</Text>;
}

/** The one sentence under a title. */
export function BeatLead({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  const c = useColors();
  return <Text style={[type.lead, { color: c.inkMuted }, style]}>{children}</Text>;
}

/** A quiet line: a reassurance, a status, an error. `live` announces it when it changes. */
export function BeatNote({ children, live, tone = 'faint', style }: {
  children: ReactNode; live?: boolean; tone?: 'faint' | 'muted' | 'ink'; style?: StyleProp<TextStyle>;
}) {
  const c = useColors();
  const color = tone === 'ink' ? c.ink : tone === 'muted' ? c.inkMuted : c.inkFaint;
  useAnnouncement(live && typeof children === 'string' ? children : null);
  return <Text accessibilityLiveRegion={live ? 'polite' : undefined} style={[type.footnote, { color }, style]}>{children}</Text>;
}

/** Says a status aloud on iOS when it appears or changes. Android reads a live region by
 *  itself; iOS has no such thing, and a note that shows up under a VoiceOver reader's finger
 *  (a save that failed, a permission that is off) would otherwise never be heard. */
export function useAnnouncement(text: string | null) {
  useEffect(() => {
    if (Platform.OS === 'ios' && text) AccessibilityInfo.announceForAccessibility(text);
  }, [text]);
}

const styles = StyleSheet.create({
  solid: {
    minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm,
    paddingHorizontal: space.xxl, borderRadius: radius.round,
  },
  plain: {
    minHeight: touchTarget, minWidth: touchTarget, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: space.xs, paddingHorizontal: space.xs,
  },
  second: { minHeight: touchTarget },
  label: { flexShrink: 1, textAlign: 'center' },
  dimmed: { opacity: 0.55 },
  pressed: { opacity: 0.6 },
  pressedFilled: { opacity: 0.85 },
  progress: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: touchTarget },
  stroke: { width: 22, height: 3, borderRadius: 2 },
});

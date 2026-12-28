// The first run's own small vocabulary: the four-part progress mark, and the two text voices every beat is written in. Kept in one file so that the four
// beats cannot drift apart: a beat composes these and adds nothing of its own to the list.
import type { ReactNode } from 'react';
import { type StyleProp, StyleSheet, Text, type TextStyle, View } from 'react-native';

import { BEATS, type Beat, beatIndex } from '@/lib/first-run-flow';
import { useAnnouncement } from '@/lib/useAnnouncement';
import { touchTarget } from '@/theme/touch';
import { space, type } from '@/theme/tokens';
import { useColors } from '@/theme/useColors';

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
  return <Text accessibilityRole="header" style={[compact ? type.introCompact : type.introTitle, styles.title, { color: c.ink }, style]}>{children}</Text>;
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

const styles = StyleSheet.create({
  // The serif's g and j reach below these tight lines, and a Text clips at its box on Android.
  title: { overflow: 'visible' },
  progress: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: touchTarget },
  stroke: { width: 22, height: 3, borderRadius: 2 },
});

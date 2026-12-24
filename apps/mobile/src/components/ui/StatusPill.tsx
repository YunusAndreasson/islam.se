// Stable status and phase labels. Keep sensor values out of the live region.
import { type ReactNode, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Icon, type IconName } from './Icon';
import { useSteadyAnnouncement } from './useSteadyAnnouncement';
import { type Palette, radius, shadow, space, type } from '@/theme/tokens';
import { hexToRgba } from '@/theme/rgba';

interface Props {
  /** A glyph, for the states the icon set has a word for. */
  icon?: IconName;
  /** Anything else in the icon's place — the Moon dial puts a small drawn Moon here. */
  leading?: ReactNode;
  text: string;
  tone: 'quiet' | 'neutral';
  c: Palette;
}

export function StatusPill({ icon, leading, text, tone, c }: Props) {
  const styles = useMemo(() => makeStyles(c), [c]);
  const color = tone === 'quiet' ? c.ink : c.accent;
  // Both compass screens announce calibration in words of their own.
  useSteadyAnnouncement(icon === 'compassCalibration' ? null : text);
  return (
    <View style={[styles.pill, tone === 'quiet' && styles.pillQuiet]}
      accessible accessibilityRole="text" accessibilityLiveRegion="polite" accessibilityLabel={text}>
      {icon ? <Icon name={icon} size={16} color={color} /> : leading}
      <Text style={[styles.text, { color }]}>{text}</Text>
    </View>
  );
}

function makeStyles(c: Palette) {
  return StyleSheet.create({
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.sm,
      paddingVertical: space.sm,
      paddingHorizontal: space.lg,
      borderRadius: radius.round,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: hexToRgba(c.accent, 0.3),
      maxWidth: '100%',
      ...shadow.button,
      shadowOpacity: 0.06,
    },
    pillQuiet: { borderColor: c.hairline },
    text: { ...type.callout, fontWeight: '600', flexShrink: 1 },
  });
}

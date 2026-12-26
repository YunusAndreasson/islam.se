// The dock's Nu and I dag badges.
import type { TextStyle, ViewStyle } from 'react-native';

import { radius, space } from '@/theme/tokens';

export function chipStyles(colors: { onAccentSoft: string; accentSoft: string }) {
  return {
    box: {
      borderRadius: radius.sm,
      paddingHorizontal: space.sm,
      paddingVertical: 3,
      backgroundColor: colors.accentSoft,
    } satisfies ViewStyle,
    // 11/700: a deliberate compact chip label, below the type scale on purpose.
    // `onAccentSoft`, not `accent`: on the dark tint the accent itself is under the text
    // floor (see the token).
    text: { fontSize: 11, fontWeight: '700', color: colors.onAccentSoft } satisfies TextStyle,
  };
}

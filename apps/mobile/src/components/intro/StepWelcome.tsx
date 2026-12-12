import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/ui/Icon';
import { type Palette, radius, space, type } from '@/theme/tokens';
import { useColors } from '@/theme/useColors';

const POINTS: readonly { icon: IconName; text: string }[] = [
  { icon: 'map', text: 'Bönestart på kartan' },
  { icon: 'notificationsOff', text: 'Påminnelser per bön' },
  { icon: 'lock', text: 'Din plats lämnar aldrig enheten' },
];

export function StepWelcome() {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);

  return (
    <View style={styles.card}>
      {/* One accessibility element per row, with the sentence spelled out rather than
          composed from the children: the glyph is decoration, and an icon-font Text node
          left in the tree lands a screen reader on an empty stop (or announces a
          private-use codepoint — the trap OptionGroup documents). */}
      {POINTS.map((point, i) => (
        <View
          key={point.text}
          style={[styles.row, i > 0 && styles.divider]}
          accessible
          accessibilityLabel={point.text}
        >
          <Icon
            name={point.icon}
            size={22}
            color={c.accent}
            style={styles.icon}
            accessibilityElementsHidden
            importantForAccessibility="no"
          />
          <Text style={styles.text}>{point.text}</Text>
        </View>
      ))}
    </View>
  );
}

function makeStyles(c: Palette) {
  return StyleSheet.create({
    // A card, not three loose lines. On a screen with this much slack the middle band was
    // the weakest thing on it — bare text floating between a strong header and a strong
    // action row, so the empty space read as emptiness rather than as margin. A block with
    // edges turns the same three sentences into an object the air can sit AROUND, and it
    // speaks the card language the method step and every settings screen already use.
    card: {
      backgroundColor: c.surface,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.border,
      overflow: 'hidden',
    },
    // `flex-start` with the icon nudged down, not `center`: a line that wraps to two rows
    // on a narrow screen would otherwise drag its glyph to the middle of the row and break
    // the column the three icons stand in.
    row: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: space.md,
      paddingVertical: space.lg,
      paddingHorizontal: space.lg,
    },
    divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.separator },
    icon: { width: 24, textAlign: 'center', marginTop: 1 },
    text: { ...type.body, color: c.ink, flex: 1 },
  });
}

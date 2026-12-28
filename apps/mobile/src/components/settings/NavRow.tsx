import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { RowChrome, rowStyles, pressDelay } from './RowChrome';
import { Icon, type IconName } from '@/components/ui/Icon';
import { space, type } from '@/theme/tokens';
import { type SettingsColors, useSettingsColors } from './theme';
import { useCompactLayout } from './useCompactLayout';

// Destination glyphs are independent of semantics. A system settings action
// leaves the app but remains a button. Only URLs are announced as links.
export type NavRowVariant = 'push' | 'external' | 'action';

export function NavRow({
  icon,
  label,
  description,
  value,
  onPress,
  variant = 'push',
  tone: toneProp,
  disabled = false,
  divider = false,
  accessibilityLabel,
  role = 'button',
}: {
  icon?: IconName;
  label: string;
  description?: string;
  /** The current setting, shown muted on the right. */
  value?: string;
  onPress: () => void;
  variant?: NavRowVariant;
  tone?: 'label' | 'action';
  /** 'link' only for a row that opens a URL. See the note above. */
  role?: 'button' | 'link';
  disabled?: boolean;
  divider?: boolean;
  /** Spelled out when the row says more than its label — "Stad: Malmö. Tryck för att
   *  byta." The icons are decorative and hidden, so nothing composes it for us. */
  accessibilityLabel?: string;
}) {
  // Resolved here rather than as a parameter default: the React Compiler cannot reorder a
  // conditional default and skips the whole component over one.
  const tone = toneProp ?? (variant === 'push' ? 'label' : 'action');
  const colors = useSettingsColors();
  const compact = useCompactLayout();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const stacked = !!description || (compact && value !== undefined);
  const name = value ? `${label}: ${value}` : label;

  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      unstable_pressDelay={pressDelay}
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel ?? (description ? `${name}. ${description}` : name)}
      style={({ pressed }) => [rowStyles.row, pressed && styles.pressed]}
    >
      <RowChrome icon={icon} divider={divider} top={stacked} />
      <View style={styles.content}>
        <View style={stacked ? styles.stacked : styles.fields}>
          <Text style={[styles.label, value !== undefined && !stacked && styles.fixedLabel, tone === 'action' && styles.action]}>{label}</Text>
          {value !== undefined && (
            <Text style={[rowStyles.value, styles.value, !stacked && styles.inline]}>{value}</Text>
          )}
        </View>
        {description && <Text style={styles.description}>{description}</Text>}
      </View>
      {variant !== 'action' && (
        <Icon name={variant === 'external' ? 'externalLink' : 'chevronRight'}
          size={variant === 'external' ? 18 : 20} color={colors.textMuted}
          accessibilityElementsHidden importantForAccessibility="no" />
      )}
    </Pressable>
  );
}

function makeStyles(colors: SettingsColors) {
  return StyleSheet.create({
    pressed: { backgroundColor: colors.accentSoft },
    content: { flex: 1, gap: space.xs },
    fields: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
    stacked: { gap: 2 },
    label: { ...type.body, flexShrink: 1, color: colors.text },
    fixedLabel: { flexShrink: 0 },
    action: { color: colors.accent },
    description: { ...type.caption, color: colors.textMuted },
    value: { color: colors.textMuted },
    inline: { flexShrink: 2, textAlign: 'right' },
  });
}

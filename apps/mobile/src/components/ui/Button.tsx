// The app's one text button, in four weights. Every filled answer, and every link that is
// not a settings row (NavRow), is this component.
import { ActivityIndicator, Pressable, type StyleProp, StyleSheet, Text, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/components/ui/Icon';
import { touchTarget } from '@/theme/touch';
import { dim, radius, space, type } from '@/theme/tokens';
import { useColors } from '@/theme/useColors';

/**
 * `filled` is a surface's one answer and appears once per surface. `second` is another real
 * answer of the same kind: the same weight of type with nothing drawn around it. `plain` is a
 * way to something smaller: a retry, a way out to the system's settings. `quiet` is a fact
 * that happens to be tappable.
 */
export function Button({ label, onPress, tone = 'filled', icon, trailingIcon, disabled, busy, accessibilityLabel, accessibilityHint, maxScale, style }: {
  label: string; onPress: () => void; tone?: 'filled' | 'second' | 'plain' | 'quiet';
  icon?: IconName; trailingIcon?: IconName; disabled?: boolean; busy?: boolean;
  accessibilityLabel?: string; accessibilityHint?: string;
  /** A ceiling on the label's text scaling, for a label in a bar that cannot grow. */
  maxScale?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const c = useColors();
  const filled = tone === 'filled';
  const quiet = tone === 'quiet';
  const color = filled ? c.onAccent : quiet ? c.inkMuted : c.accent;
  const text = filled || tone === 'second' ? type.bodyStrong : quiet ? type.footnote : type.callout;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled || !!busy, busy: !!busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        filled && [styles.filled, { backgroundColor: c.accent }],
        pressed && (filled ? dim.pressedFill : dim.pressed),
        (disabled || busy) && dim.disabled,
        style,
      ]}
    >
      {busy
        ? <ActivityIndicator size="small" color={color} />
        : icon && <Icon name={icon} size={quiet ? 16 : 20} color={color} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />}
      <Text maxFontSizeMultiplier={maxScale} numberOfLines={maxScale ? 1 : undefined} style={[text, styles.label, { color }]}>{label}</Text>
      {trailingIcon && <Icon name={trailingIcon} size={quiet ? 14 : 18} color={color} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: touchTarget, minWidth: touchTarget, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: space.xs, paddingHorizontal: space.xs,
  },
  filled: { minHeight: 48, gap: space.sm, paddingHorizontal: space.xxl, borderRadius: radius.round },
  label: { flexShrink: 1, textAlign: 'center' },
});

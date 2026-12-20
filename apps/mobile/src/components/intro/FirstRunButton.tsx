import { type LayoutChangeEvent, Pressable, Text } from 'react-native';
import { Icon, type IconName } from '@/components/ui/Icon';
import { touchTarget } from '@/theme/touch';
import { radius, space, type } from '@/theme/tokens';
import { useColors } from '@/theme/useColors';

export function FirstRunButton({ row, label, onPress, filled, disabled, outline, icon, trailingIcon, onLayout }: {
  row?: boolean;
  icon?: IconName;
  trailingIcon?: 'chevronRight' | 'externalLink';
  onLayout?: (event: LayoutChangeEvent) => void;
  label: string; onPress: () => void; filled?: boolean; disabled?: boolean; outline?: boolean;
}) {
  const c = useColors();
  const color = filled ? c.onAccent : outline ? c.ink : c.accent;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onLayout={onLayout} disabled={disabled} accessibilityState={{ disabled: !!disabled }}
    onPress={onPress} style={({ pressed }) => ({
      flexDirection: 'row', gap: row ? space.sm : space.xs, minHeight: touchTarget, minWidth: touchTarget, justifyContent: 'center', alignItems: 'center', paddingHorizontal: filled || outline ? space.lg : 2,
      borderRadius: radius.round, borderWidth: outline ? 1 : 0, borderColor: c.highlightText,
      backgroundColor: filled ? c.accent : 'transparent', opacity: disabled || pressed ? 0.65 : 1,
    })}>
    {icon && <Icon name={icon} size={18} color={color} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />}
    <Text style={row ? [type.body, { flex: 1, color: c.ink }] : [type.bodyStrong, { flexShrink: 1, color, textAlign: 'center' }]}>{label}</Text>
    {trailingIcon && <Icon name={trailingIcon} size={18} color={color} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />}
  </Pressable>;
}

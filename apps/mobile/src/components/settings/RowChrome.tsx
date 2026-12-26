import { StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/ui/Icon';
import { space, type } from '@/theme/tokens';
import { useSettingsColors } from './theme';

const iconSize = 22;
export const pressDelay = 80;
export const rowStyles = StyleSheet.create({
  row: {
    minHeight: 52,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  value: { ...type.callout, fontVariant: ['tabular-nums'] },
  line: { position: 'absolute', top: 0, right: 0, height: StyleSheet.hairlineWidth },
});

// Keep the separator inside the full-width press target without changing row height.
export function RowChrome({ icon, divider, top = false }: {
  icon?: IconName;
  divider?: boolean;
  top?: boolean;
}) {
  const colors = useSettingsColors();
  return (
    <>
      {divider && <View pointerEvents="none" style={[rowStyles.line, {
        left: icon ? space.lg + iconSize + space.md : space.lg,
        backgroundColor: colors.separator,
      }]} />}
      {icon && <Icon name={icon} size={iconSize} color={colors.textMuted}
        style={top ? { alignSelf: 'flex-start', marginTop: 1 } : undefined}
        accessibilityElementsHidden importantForAccessibility="no" />}
    </>
  );
}

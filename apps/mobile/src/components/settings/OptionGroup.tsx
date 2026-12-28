import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { hapticSelection } from '@/lib/haptics';
import { type } from '@/theme/tokens';
import { RowChrome, rowStyles } from './RowChrome';
import { useSettingsColors } from './theme';

export interface Option<T extends string> {
  value: T;
  label: string;
}

// Radio rows for the mosque correction form and the Moon's large-text layout.
export function OptionGroup<T extends string>({
  options, value, onChange,
}: {
  options: readonly Option<T>[];
  value: T | null;
  onChange: (value: T) => void;
}) {
  const colors = useSettingsColors();
  return (
    <View>
      {options.map((opt, i) => {
        const selected = opt.value === value;
        return (
          <Pressable
            key={opt.value}
            onPress={() => {
              if (!selected) hapticSelection();
              onChange(opt.value);
            }}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            accessibilityLabel={opt.label}
            style={({ pressed }) => [
              rowStyles.row,
              pressed && { backgroundColor: colors.accentSoft },
            ]}
          >
            <RowChrome divider={i > 0} />
            <Text style={[styles.label, { color: colors.text }]}>{opt.label}</Text>
            {selected && (
              <Icon name="check" size={22} color={colors.accent}
                accessibilityElementsHidden importantForAccessibility="no" />
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { ...type.body, flex: 1 },
});

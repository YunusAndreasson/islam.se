import { MenuView, type MenuComponentRef } from '@expo/ui/community/menu';
import { useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { space, type } from '@/theme/tokens';
import { useActiveScheme } from '@/theme/useColors';
import type { Option } from './OptionGroup';
import { useSettingsColors } from './theme';
import { useCompactLayout } from './useCompactLayout';

export function ChoiceRow<T extends string>({
  label, options, value, onChange, divider, showDetail, standard,
}: {
  label: string;
  options: readonly Option<T>[];
  value: T | null;
  onChange: (value: T) => void;
  divider?: boolean;
  showDetail?: boolean;
  standard?: T;
}) {
  const c = useSettingsColors();
  const scheme = useActiveScheme();
  const stacked = useCompactLayout();
  const menu = useRef<MenuComponentRef>(null);
  const [width, setWidth] = useState<number>();
  const current = options.find(o => o.value === value);
  // A null selection means per-prayer values differ. Never select a default on open.
  const title = current?.label ?? value ?? 'Olika per bön';
  const detail = showDetail && current?.description;
  return (
    <View onLayout={e => setWidth(e.nativeEvent.layout.width)}
      style={divider && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.separator }}>
      <MenuView ref={menu} colorScheme={scheme} title={label}
        actions={options.map(o => ({
          id: o.value,
          title: o.value === standard ? `${o.label} · standard` : o.label,
          state: o.value === value ? 'on' : 'off',
        }))}
        onPressAction={({ nativeEvent }) => {
          const choice = options.find(o => o.value === nativeEvent.event);
          if (choice && choice.value !== value) onChange(choice.value);
        }}>
        <View accessible accessibilityRole="button" accessibilityLabel={`${label}: ${title}`}
          accessibilityActions={Platform.OS === 'android' ? [{ name: 'activate' }] : undefined}
          onAccessibilityAction={({ nativeEvent }) => {
            if (Platform.OS === 'android' && nativeEvent.actionName === 'activate') menu.current?.show();
          }}
          style={[styles.row, { width }]}>
          <View style={[styles.fields, stacked && styles.stacked]}>
            <Text style={{ ...type.body, color: c.text }}>{label}</Text>
            <Text style={{ ...type.body, flexShrink: 1, color: c.textMuted, textAlign: stacked ? 'left' : 'right' }}>
              {title}
            </Text>
          </View>
          <Icon name="chevronDown" size={20} color={c.textMuted} />
        </View>
      </MenuView>
      {detail && <Text style={[styles.detail, { color: c.textMuted }]}>{detail}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 50, paddingHorizontal: space.lg, paddingVertical: space.md,
    flexDirection: 'row', alignItems: 'center', gap: space.sm,
  },
  fields: { flex: 1, flexDirection: 'row', justifyContent: 'space-between', gap: space.md },
  stacked: { flexDirection: 'column', gap: space.xs },
  detail: { ...type.caption, paddingHorizontal: space.lg, paddingBottom: space.md },
});

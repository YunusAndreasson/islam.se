import { useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { RowChrome, rowStyles } from './RowChrome';
import { Icon, type IconName } from '@/components/ui/Icon';
import { space, type } from '@/theme/tokens';
import { ChoiceMenu, type ChoiceMenuRef } from './ChoiceMenu';
import type { MenuOption } from '@/lib/settings/options';
import { useSettingsColors } from './theme';
import { useCompactLayout } from './useCompactLayout';

export function ChoiceRow<T extends string>({
  icon, label, options, value, onChange, divider, showDetail, standard,
}: {
  icon?: IconName;
  label: string;
  options: readonly MenuOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  divider?: boolean;
  showDetail?: boolean;
  standard?: T;
}) {
  const c = useSettingsColors();
  const stacked = useCompactLayout();
  const menu = useRef<ChoiceMenuRef>(null);
  const [width, setWidth] = useState<number>();
  const current = options.find(o => o.value === value);
  // A null selection means per-prayer values differ. Never select a default on open.
  const title = current?.label ?? value ?? 'Olika per bön';
  const detail = showDetail && current?.description;
  return (
    <View onLayout={e => setWidth(e.nativeEvent.layout.width)}>
      <ChoiceMenu ref={menu} title={label}
        choices={options.map(o => ({
          id: o.value,
          title: o.value === standard ? `${o.label} · standard` : o.label,
          on: o.value === value,
        }))}
        onChoose={(id) => {
          const choice = options.find(o => o.value === id);
          if (choice && choice.value !== value) onChange(choice.value);
        }}>
        <View accessible accessibilityRole="button" accessibilityLabel={`${label}: ${title}`}
          accessibilityActions={Platform.OS === 'android' ? [{ name: 'activate' }] : undefined}
          onAccessibilityAction={({ nativeEvent }) => {
            if (Platform.OS === 'android' && nativeEvent.actionName === 'activate') menu.current?.show();
          }}
          style={[rowStyles.row, { width }]}>
          <RowChrome icon={icon} divider={divider} top={stacked} />
          <View style={[styles.fields, stacked && styles.stacked]}>
            <Text style={{ ...type.body, flexShrink: 1, color: c.text }}>{label}</Text>
            <Text style={{ ...rowStyles.value, flexShrink: 1, color: c.textMuted, textAlign: stacked ? 'left' : 'right' }}>
              {title}
            </Text>
          </View>
          <Icon name="chevronDown" size={20} color={c.textMuted} />
        </View>
      </ChoiceMenu>
      {detail && <Text style={[styles.detail, { color: c.textMuted }]}>{detail}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  fields: { flex: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm },
  stacked: { flexDirection: 'column', alignItems: 'stretch', gap: space.xs },
  detail: { ...type.caption, paddingHorizontal: space.lg, paddingBottom: space.md },
});

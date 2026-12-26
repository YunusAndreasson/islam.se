import { Host, Stepper as SwiftStepper } from '@expo/ui/swift-ui';
import { useActiveScheme } from '@/theme/useColors';
import { useLayoutEffect, useMemo, useRef } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { hapticSelection } from '@/lib/haptics';
import { dim, radius, space, type } from '@/theme/tokens';
import { RowChrome, rowStyles } from './RowChrome';
import { Icon, type IconName } from '@/components/ui/Icon';
import { type SettingsColors, useSettingsColors } from './theme';
import { useCompactLayout } from './useCompactLayout';

// A labelled −/value/+ stepper row for integer settings (minute adjustments,
// Hijri day offset). SwiftUI owns repeat presses on iOS.
export function Stepper({
  icon,
  label,
  detail,
  value,
  onChange,
  min = -120,
  max = 120,
  step = 1,
  format,
  formatSpoken,
  divider = false,
}: {
  icon?: IconName;
  label: string;
  detail?: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  format?: (value: number) => string;
  formatSpoken?: (value: number) => string;
  divider?: boolean;
}) {
  const scheme = useActiveScheme();
  const stacked = useCompactLayout();
  const colors = useSettingsColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const clamp = (n: number) => Math.max(min, Math.min(max, n));
  // A step counts TAPS, not renders. Recomputing from the `value` prop looks equivalent
  // and is not: the settings screens recompute a live prayer preview on every write, so a
  // burst of taps arrives together once JS frees up, React batches them into one render,
  // and every call in that batch reads the same `value`. Ten taps on "Öka Fajr" moved the
  // offset four minutes (measured on an emulator, 2026-08-25).
  //
  // So the base is the value last ASKED for, remembered next to the `value` it was asked
  // from: while that mark still matches we are inside one batch and the taps accumulate;
  // once the prop moves, the parent's value is the truth again.
  const requested = useRef({ value, from: value });
  // The mark is settled once the parent has taken the value. Left standing, a reset that
  // brings the prop back to where the tap started would match it again, and the next step
  // would count from a value that is gone.
  useLayoutEffect(() => {
    if (requested.current.value === value) requested.current = { value, from: value };
  }, [value]);
  // A selection tick only when the clamped value actually moves — stepping through discrete
  // values is class 3 in lib/haptics, the same tick as every other stepper in the app.
  // No buzz at min/max (the button is also `disabled` there, so it's double-guarded).
  const stepBy = (delta: number) => {
    const base = requested.current.from === value ? requested.current.value : value;
    const next = clamp(base + delta);
    requested.current = { value: next, from: value };
    if (next === base) return;
    hapticSelection();
    onChange(next);
  };
  const display = format ? format(value) : String(value);
  const spoken = formatSpoken?.(value) ?? display;
  if (Platform.OS === 'ios') {
    return (
      <View style={[rowStyles.row, styles.padding]}>
        <RowChrome icon={icon} divider={divider} top={!!detail} />
        <View style={styles.heading}>
          <Host colorScheme={scheme} matchContents={{ vertical: true }}>
            <SwiftStepper label={`${label}  ${spoken}`} value={value}
              min={min} max={max} step={step} onValueChange={onChange} />
          </Host>
          {detail && <Text style={styles.detail}>{detail}</Text>}
        </View>
      </View>
    );
  }
  return (
    <View style={[rowStyles.row, styles.padding]}>
      <RowChrome icon={icon} divider={divider} top={stacked || !!detail} />
      <View style={[styles.row, stacked && styles.stackedRow]}>
        <View style={!stacked && styles.heading} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Text style={styles.label}>{label}</Text>
          {detail && <Text style={styles.detail}>{detail}</Text>}
        </View>
        <View style={[styles.control, stacked && styles.stackedControl]}>
          <Pressable
            onPress={() => stepBy(-step)}
            disabled={value <= min}
            accessibilityRole="button"
            accessibilityLabel={`Minska ${label}`}
            style={({ pressed }) => [styles.btn, pressed && styles.pressed, value <= min && dim.disabled]}
          >
            <Icon name="remove" size={20} color={value <= min ? colors.textMuted : colors.accent} />
          </Pressable>
          <View
            style={[styles.valueBox, stacked && styles.stackedValue]}
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={label}
            accessibilityValue={{ min, max, now: value, text: detail ? `${spoken}, ${detail}` : spoken }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={({ nativeEvent }) => {
              if (nativeEvent.actionName === 'increment') stepBy(step);
              if (nativeEvent.actionName === 'decrement') stepBy(-step);
            }}
          >
            <Text style={styles.value}>{display}</Text>
          </View>
          <Pressable
            onPress={() => stepBy(step)}
            disabled={value >= max}
            accessibilityRole="button"
            accessibilityLabel={`Öka ${label}`}
            style={({ pressed }) => [styles.btn, pressed && styles.pressed, value >= max && dim.disabled]}
          >
            <Icon name="add" size={20} color={value >= max ? colors.textMuted : colors.accent} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

function makeStyles(colors: SettingsColors) {
  return StyleSheet.create({
    padding: { paddingVertical: space.sm },
    row: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.xs },
    stackedRow: { flexDirection: 'column', alignItems: 'stretch', gap: space.xs },
    heading: { flex: 1 },
    stackedControl: { alignSelf: 'stretch' },
    valueBox: { minWidth: 48, minHeight: 48, justifyContent: 'center' },
    stackedValue: { flex: 1, minWidth: 0 },
    label: { ...type.body, color: colors.text },
    detail: { ...type.caption, color: colors.textMuted, marginTop: space.xs },
    control: { flexDirection: 'row', alignItems: 'center' },
    btn: {
      width: 48,
      height: 48,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.xl,
    },
    pressed: { backgroundColor: colors.accentSoft },
    value: {
      ...type.body,
      color: colors.text,
      textAlign: 'center',
      fontVariant: ['tabular-nums'],
    },
  });
}

import { type ReactNode, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { card, space, type } from '@/theme/tokens';
import { type SettingsColors, useSettingsColors } from './theme';

export function SettingSection({
  title,
  footnote,
  children,
}: {
  title?: string;
  footnote?: string;
  children: ReactNode;
}) {
  const colors = useSettingsColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <View style={styles.wrap}>
      {title ? <Text accessibilityRole="header" style={styles.title}>{title}</Text> : null}
      <View style={styles.card}>{children}</View>
      {footnote ? <Text style={styles.footnote}>{footnote}</Text> : null}
    </View>
  );
}

function makeStyles(colors: SettingsColors) {
  return StyleSheet.create({
    wrap: { marginBottom: space.xxl },
    title: { ...type.label, color: colors.textMuted, marginHorizontal: space.lg, marginBottom: space.sm },
    card: {
      ...card,
      backgroundColor: colors.card,
    },
    footnote: {
      ...type.caption,
      color: colors.textMuted,
      marginTop: space.sm,
      marginHorizontal: space.lg,
    },
  });
}

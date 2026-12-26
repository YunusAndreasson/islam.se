// Something went wrong, said beside the control it concerns. Brass, not red: the app has no
// destructive red, and brass is already its "look here" signal.
import { StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { radius, space, type } from '@/theme/tokens';
import { useColors } from '@/theme/useColors';

export function Notice({ children }: { children: string }) {
  const c = useColors();
  return (
    <View style={[styles.notice, { backgroundColor: c.highlightSoft }]}>
      <Icon name="errorOutline" size={20} color={c.highlightText} />
      <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[type.callout, styles.text, { color: c.ink }]}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  notice: { flexDirection: 'row', gap: space.sm, padding: space.md, borderRadius: radius.lg },
  text: { flex: 1 },
});

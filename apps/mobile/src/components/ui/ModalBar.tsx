import { StyleSheet, Text, View } from 'react-native';

import { space, type } from '@/theme/tokens';
import { useColors } from '@/theme/useColors';
import { useCloseRoute } from '@/components/nav/useCloseRoute';
import { CloseButton } from './CloseButton';

export function ModalBar() {
  const close = useCloseRoute();
  return (
    <View style={styles.bar}>
      <CloseButton target="modal" onPress={close} />
    </View>
  );
}

/** Shared title below the fixed bar, inside the screen’s content gutters. */
export function ModalTitle({ children }: { children: string }) {
  const c = useColors();
  return <Text accessibilityRole="header" style={[styles.title, { color: c.ink }]}>{children}</Text>;
}

const styles = StyleSheet.create({
  title: { ...type.title, marginBottom: space.xl, marginTop: space.xs },
  bar: { alignItems: 'flex-end' },
});

import { Stack } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useCloseRoute } from '@/components/nav/useCloseRoute';
import { CLOSE_LABEL, CloseButton } from '@/components/ui/CloseButton';
import { LIQUID_GLASS } from '@/components/ui/GlassSurface';
import { CLOSE_SYMBOL } from '@/components/ui/Icon';
import { space, type } from '@/theme/tokens';
import { useColors } from '@/theme/useColors';

// UIKit supplies the glass, touch feedback and accessibility for toolbar items.
// Keep the bar in place while the Moon almanac owns dismissal.
export function ModalToolbar({ title, covered = false }: { title: string; covered?: boolean }) {
  const close = useCloseRoute();
  const colors = useColors();
  return <Stack.Screen options={{
    title,
    headerTitle: '',
    headerShown: true,
    headerStyle: { backgroundColor: colors.paper },
    headerTintColor: colors.ink,
    headerShadowVisible: false,
    headerBackVisible: false,
    ...(LIQUID_GLASS ? {
      unstable_headerRightItems: () => covered ? [] : [{
        type: 'button',
        label: CLOSE_LABEL,
        accessibilityLabel: CLOSE_LABEL,
        icon: { type: 'sfSymbol', name: CLOSE_SYMBOL },
        onPress: close,
      }],
    } : {
      headerRight: () => covered ? null : <CloseButton onPress={close} />,
    }),
  }} />;
}

/** The large title at the top of a sheet's own content. */
export function ModalTitle({ children }: { children: string }) {
  const c = useColors();
  return <Text accessibilityRole="header" style={[styles.title, { color: c.ink }]}>{children}</Text>;
}

/** The line under a sheet's title: the place, the day. */
export function ModalSubtitle({ children, numberOfLines }: { children: ReactNode; numberOfLines?: number }) {
  const c = useColors();
  return <Text style={[type.callout, { color: c.inkMuted }]} numberOfLines={numberOfLines}>{children}</Text>;
}

export function ModalHeader({ title, covered, subtitle }: {
  title: string;
  covered?: boolean;
  /** A ModalSubtitle, or the control that stands in for one. The content below then sets
   *  its own distance; a title alone brings it. */
  subtitle?: ReactNode;
}) {
  return (
    <View style={!subtitle && styles.alone}>
      <ModalToolbar title={title} covered={covered} />
      <ModalTitle>{title}</ModalTitle>
      {subtitle}
    </View>
  );
}

const styles = StyleSheet.create({
  title: { ...type.title, marginTop: space.xs, marginBottom: space.xs },
  alone: { marginBottom: space.lg },
});

import { Stack } from 'expo-router';

import { useCloseRoute } from '@/components/nav/useCloseRoute';
import { CLOSE_LABEL, CloseButton } from '@/components/ui/CloseButton';
import { LIQUID_GLASS } from '@/components/ui/GlassSurface';
import { CLOSE_SYMBOL } from '@/components/ui/Icon';

export function SettingsHeader({ title, root = false }: { title: string; root?: boolean }) {
  const close = useCloseRoute();
  if (!root) return <Stack.Screen options={{ title }} />;

  // UIKit supplies the glass, touch feedback and accessibility for toolbar items.
  return <Stack.Screen options={{
    title,
    headerBackVisible: false,
    ...(LIQUID_GLASS ? {
      unstable_headerRightItems: () => [{
        type: 'button',
        label: CLOSE_LABEL,
        accessibilityLabel: CLOSE_LABEL,
        icon: { type: 'sfSymbol', name: CLOSE_SYMBOL },
        onPress: close,
      }],
    } : {
      headerRight: () => <CloseButton onPress={close} />,
    }),
  }} />;
}

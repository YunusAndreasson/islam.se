import { Stack, useRouter } from 'expo-router';
import { Pressable } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { useColors } from '@/theme/useColors';

function CloseSettings() {
  const router = useRouter();
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Stäng"
      onPress={() => router.canGoBack() ? router.back() : router.replace('/bonetider')}
      style={({ pressed }) => ({
        width: 48, height: 48, alignItems: 'center', justifyContent: 'center',
        opacity: pressed ? 0.55 : 1,
      })}
    >
      <Icon name="close" size={24} color={colors.ink} />
    </Pressable>
  );
}

const closeButton = () => <CloseSettings />;

export function SettingsHeader({ title, root = false }: { title: string; root?: boolean }) {
  return <Stack.Screen options={root
    ? { title, headerBackVisible: false, headerRight: closeButton }
    : { title }} />;
}

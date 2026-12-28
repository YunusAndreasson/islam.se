import { Stack } from 'expo-router';
import { View } from 'react-native';

import { useColors } from '@/theme/useColors';
import { useReadingColumn } from '@/theme/window-layout';

// Give direct links to detail screens a native back destination.
export const unstable_settings = { anchor: 'installningar' };

export default function SettingsLayout() {
  const c = useColors();
  const column = useReadingColumn();
  const background = { backgroundColor: c.paper };
  return (
    <View style={[{ flex: 1 }, background]}>
      <View style={[{ flex: 1, overflow: 'hidden' }, column]}>
        <Stack screenOptions={{
          headerShown: true,
          headerStyle: background,
          headerTintColor: c.ink,
          headerShadowVisible: false,
          headerBackButtonDisplayMode: 'minimal',
          contentStyle: background,
        }}>
          <Stack.Screen name="installningar" options={{ title: 'Inställningar', headerTitle: '' }} />
        </Stack>
      </View>
    </View>
  );
}

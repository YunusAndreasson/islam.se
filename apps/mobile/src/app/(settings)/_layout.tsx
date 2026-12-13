import { Stack } from 'expo-router';
import { I18nManager, Platform, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useColors } from '@/theme/useColors';
import { useReadingColumn } from '@/theme/window-layout';

// The Settings sheet is a nested stack so "Om appen" can push the full About page
// *inside* it (the iOS-Settings pattern: a sheet whose rows push detail screens, a
// back arrow returns). The root _layout presents this whole group as a modal; here we
// just stack installningar → om with no native header (each screen draws its own
// editorial title + its own close/back control, consistent with the rest of the app).
// The anchor puts Inställningar under a screen deep-linked straight into the group, so its
// back control has somewhere to go.
export const unstable_settings = { anchor: 'installningar' };

export default function SettingsLayout() {
  const c = useColors();
  const column = useReadingColumn();
  // Keep the status bar area outside the moving pages. Clip the transition
  // to the reading column so neither page paints into the inset or gutters.
  const background = { backgroundColor: c.paper };
  const animation = Platform.OS === 'android'
    ? (I18nManager.isRTL ? 'slide_from_left' : 'slide_from_right')
    : 'default';
  return (
    <SafeAreaView edges={['top']} style={[{ flex: 1 }, background]}>
      <View style={[{ flex: 1, overflow: 'hidden' }, column, background]}>
        <Stack screenOptions={{ headerShown: false, animation, contentStyle: background }} />
      </View>
    </SafeAreaView>
  );
}

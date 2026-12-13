import { useRouter } from 'expo-router';
import { useRef } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PlacePicker } from '@/components/settings/PlacePicker';
import { ModalBar, ModalTitle } from '@/components/ui/ModalBar';
import { usePlaceSearch } from '@/lib/location/place-search';
import type { SwedishPlace } from '@/lib/places/data';
import { namedPlace } from '@/lib/places/nearest';
import { space } from '@/theme/tokens';
import { useColors } from '@/theme/useColors';
import { useReadingColumn } from '@/theme/window-layout';

export default function SokPlats() {
  const router = useRouter();
  const colors = useColors();
  const column = useReadingColumn();
  const [search, setSearch] = usePlaceSearch();
  const picked = useRef(false);
  const selected = search?.selected ?? null;

  function pick(place: SwedishPlace) {
    if (picked.current) return;
    picked.current = true;
    Keyboard.dismiss();
    setSearch({ selected, result: namedPlace(place) });
    router.dismissTo('/bonetider');
  }

  return (
    <SafeAreaView style={[styles.sheet, { backgroundColor: colors.paper }]}>
      <View
        testID="prayer-place-search-content"
        style={[styles.sheet, column]}
        onAccessibilityEscape={() => router.dismissTo('/bonetider')}
      >
        <ModalBar variant="close" fallback="/bonetider" />
        <View style={styles.content}>
          <ModalTitle>Sök plats</ModalTitle>
          <PlacePicker selected={selected} onPick={pick} />
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1 },
  content: { flex: 1, paddingHorizontal: space.lg },
});

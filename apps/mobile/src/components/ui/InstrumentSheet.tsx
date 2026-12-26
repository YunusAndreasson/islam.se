// Qibla, Moon and Weather keep the close button fixed while the location
// and readings scroll together in the same column.
import { useRouter } from 'expo-router';
import { Pressable, ScrollView, type ScrollViewProps, StyleSheet, Text, View } from 'react-native';

import { useReadingColumn } from '@/theme/window-layout';
import { ModalHeader, ModalSubtitle } from './ModalHeader';
import { Icon } from './Icon';
import { useLocation } from '@/lib/location/context';
import { dim, space, type } from '@/theme/tokens';
import { useColors } from '@/theme/useColors';

interface Props {
  title: string;
  /** What the screen shows for the fallback place, in the reader's terms — "riktningen",
   *  "tiderna". Left out by a screen that shows nothing until a place is chosen. */
  what?: string;
  /** A place the screen was opened FOR — a town looked up on the map — in place of the
   *  reader's own. It is never the fallback, so it never offers "Välj ort". */
  place?: string;
}

type SheetProps = Props & { covered?: boolean } & Pick<ScrollViewProps, 'children' | 'onScroll' | 'scrollEventThrottle' | 'contentContainerStyle'>;

export function InstrumentSheet({ title, covered, what, place, children, contentContainerStyle, ...scroll }: SheetProps) {
  const column = useReadingColumn();

  return (
    <ScrollView {...scroll} contentContainerStyle={[{ flexGrow: 1 }, column, contentContainerStyle]}>
      <View style={styles.header}>
        <ModalHeader title={title} covered={covered} subtitle={<PlaceHeader what={what} place={place} />} />
      </View>
      {children}
    </ScrollView>
  );
}

function PlaceHeader({ what, place }: Omit<Props, 'title'>) {
  const router = useRouter();
  const c = useColors();
  const { label, source } = useLocation();
  const isFallback = !place && source === 'default';
  const placeLabel = place ?? label.replace(/\s*\([^)]*\)\s*$/, '');

  return isFallback ? (
    <Pressable
      // Navigation to byt-plats — no haptic (lib/haptics policy).
      onPress={() => router.navigate('/(settings)/byt-plats')}
      // 12 rather than 10 top/bottom: with the ~20 dp row that is exactly the 44 dp
      // target the sibling settings link reserves with minHeight — bought here through
      // hit area instead, so the header doesn't grow a gap in the state where this
      // control is absent.
      hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
      style={({ pressed }) => [styles.placePick, pressed && dim.pressed]}
      accessibilityRole="button"
      accessibilityLabel="Välj ort"
      accessibilityHint={what && `${what[0]!.toUpperCase()}${what.slice(1)} gäller Stockholm tills du väljer.`}
    >
      <Icon name="place" size={14} color={c.accent} />
      <Text style={[styles.placePickText, { color: c.accent }]} numberOfLines={1}>
        Välj ort
      </Text>
    </Pressable>
  ) : (
    <ModalSubtitle numberOfLines={1}>{placeLabel}</ModalSubtitle>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: space.lg },
  placePick: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  placePickText: { ...type.callout, fontWeight: '600', flexShrink: 1 },
});

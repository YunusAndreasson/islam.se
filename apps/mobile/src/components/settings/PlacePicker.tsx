// Browse / search every Swedish tätort (~2,100 places from the bundled
// GeoNames-derived dataset).
//
// Lifted out of (settings)/byt-plats so the introduction can offer the search inline, on a
// step, without a router push — the wizard owns its own navigation and a picker that pops a
// route would escape it. The routes are thin shells around this component; every caller gets
// the same search and the same haptic.
//
// Search is normalised so "alm" finds "Älmhult" and "umea" finds "Umeå": the å/ä/ö →
// a/a/o fold + lower-case happens on both query and place name before comparison.
//
// The order when nobody has searched: largest town first while no place is chosen, and once
// one is, that place and then the towns nearest to it. Somebody who changes a chosen place has
// usually moved, or wants the next town over, and a list by population opened on neighbours
// that had nothing to do with each other.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  type ListRenderItemInfo,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useSettingsColors, type SettingsColors } from '@/components/settings/theme';
import { Icon } from '@/components/ui/Icon';
import { hapticSelection } from '@/lib/haptics';
import type { SwedishPlace } from '@/lib/places/data';
import { countyName, getPlaces, haversineKm } from '@/lib/places/nearest';
import type { NamedLocation } from '@/lib/settings/types';
import { useAnnouncement } from '@/lib/useAnnouncement';
import { touchTarget } from '@/theme/touch';
import { pressDelay } from './RowChrome';
import { radius, space, type } from '@/theme/tokens';

/** Lower-case + strip combining marks so å/ä/ö match a/a/o for search. */
function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Every place by distance from the chosen one, which therefore comes first. */
function nearestFirst({ latitude, longitude }: NamedLocation): SwedishPlace[] {
  return getPlaces()
    .map((place) => ({ place, km: haversineKm(latitude, longitude, place.lat, place.lon) }))
    .sort((a, b) => a.km - b.km)
    .map(({ place }) => place);
}

const NUMBER_FMT = new Intl.NumberFormat('sv-SE');
let searchIndex: { place: SwedishPlace; name: string; folded: string; county: string; searchText: string }[] | undefined;
function searchablePlaces() {
  return searchIndex ??= getPlaces().map((place) => ({
    place,
    name: place.name.toLowerCase(), folded: fold(place.name), county: place.county.toLowerCase(),
    searchText: fold(place.name + ' ' + place.county),
  }));
}

// Fixed list-row metric — must be a constant for FlatList getItemLayout below
// (not a spacing token). Holds the row at a comfortable two-line height.
const ROW_HEIGHT = 64;
// The real vertical pitch between rows: each row also renders a `space.xs`
// ItemSeparatorComponent beneath it. getItemLayout must measure from pitch, not
// ROW_HEIGHT, or offsets drift by space.xs·index deep in the 2,100-place list.
const ROW_PITCH = ROW_HEIGHT + space.xs;

const keyFor = (p: { name: string; latitude: number; longitude: number }): string =>
  `${p.name}|${p.latitude}|${p.longitude}`;

interface Props {
  children?: React.ReactNode;
  /** The place currently stored as `manualLocation`, so its row shows a check. */
  selected: NamedLocation | null;
  /** A place was tapped. The picker owns feedback for a changed selection. */
  onPick: (place: SwedishPlace) => void;
  /** One continuous list on the ground it is given (the first run's sheet): no card around
   *  each town, no count of the whole register, and always the largest towns first, since the
   *  town it already has may be a fallback nobody chose. Same rows, same pitch, same search. */
  plain?: boolean;
}

export function PlacePicker({ selected, onPick, children, plain }: Props) {
  const places = getPlaces();
  const { width, fontScale } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const flexibleRows = fontScale > 1 || width < 360;
  const colors = useSettingsColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [query, setQuery] = useState('');
  const listRef = useRef<FlatList<SwedishPlace>>(null);
  const previousQuery = useRef(query);

  useLayoutEffect(() => {
    if (previousQuery.current === query) return;
    previousQuery.current = query;
    // A new result set must start at its first match, rather than inheriting the
    // previous list's native scroll offset.
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [query]);

  const selectedKey = selected ? keyFor(selected) : null;

  const browsed = selected && !plain ? nearestFirst(selected) : places;

  // The 2,100 places are sorted by population descending in data.ts. The
  // filter is a linear pass + fold-compare — at this size that's well under
  // a frame even on a low-end device, no virtualised index needed.
  const results = useMemo(() => {
    const raw = query.trim().toLowerCase();
    const q = fold(raw);
    if (!q) return browsed;
    // Stable buckets preserve population order among equally good matches.
    const groups = Array.from({ length: 8 }, (): SwedishPlace[] => []);
    for (const { place, name, folded, county, searchText } of searchablePlaces()) {
      if (folded === q) groups[name === raw ? 0 : 1]!.push(place);
      else if (folded.startsWith(q)) groups[name.startsWith(raw) ? 2 : 3]!.push(place);
      else if (folded.includes(q)) groups[name.includes(raw) ? 4 : 5]!.push(place);
      else if (searchText.includes(q)) {
        groups[(name + ' ' + county).includes(raw) ? 6 : 7]!.push(place);
      }
    }
    return groups.flat();
  }, [query, browsed]);

  const searching = query.trim() !== '';
  const total = `${NUMBER_FMT.format(places.length)} orter i Sverige`;
  const status = searching
    ? results.length === 0 ? 'Hittar ingen ort som heter så. Prova en större ort i närheten.'
      : `${NUMBER_FMT.format(results.length)} ${results.length === 1 ? 'träff' : 'träffar'}`
    : plain ? null : selected ? `${total}, närmast ${selected.name} först` : total;
  // Said when the typing rests, or VoiceOver would queue one count per letter.
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(searching ? status : null), 500);
    return () => clearTimeout(timer);
  }, [searching, status]);
  useAnnouncement(settled);

  const pick = (place: SwedishPlace) => {
    if (keyFor({ name: place.name, latitude: place.lat, longitude: place.lon }) !== selectedKey) hapticSelection();
    onPick(place);
  };
  const onlyMatch = results.length === 1 ? results[0] : undefined;

  const renderItem = ({ item }: ListRenderItemInfo<SwedishPlace>): React.ReactElement => {
    const isSelected =
      keyFor({ name: item.name, latitude: item.lat, longitude: item.lon }) === selectedKey;
    const county = countyName(item.county);
    return (
      <Pressable
        unstable_pressDelay={pressDelay}
        onPress={() => pick(item)}
        accessibilityRole="button"
        accessibilityLabel={county ? `${item.name}, ${county}` : item.name}
        accessibilityState={{ selected: isSelected }}
        style={({ pressed }) => [
          styles.row,
          plain && styles.rowPlain,
          flexibleRows && styles.flexibleRow,
          isSelected && !plain && styles.rowSelected,
          pressed && (plain ? styles.rowPlainPressed : styles.rowPressed),
        ]}
      >
        <View style={styles.rowText}>
          <Text style={[styles.rowName, isSelected && styles.rowNameSelected]}>{item.name}</Text>
          {!!county && <Text style={styles.rowMeta}>{county}</Text>}
        </View>
        {isSelected ? <Icon name="check" size={20} color={colors.highlightText} /> : null}
      </Pressable>
    );
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.searchWrap}>
        <Icon name="search" size={18} color={colors.textMuted} />
        <TextInput
          style={styles.searchInput}
          placeholder="Sök ort eller län"
          placeholderTextColor={colors.textMuted}
          cursorColor={colors.accent}
          selectionHandleColor={colors.accent}
          autoCapitalize="none"
          autoCorrect={false}
          value={query}
          onChangeText={setQuery}
          enterKeyHint={onlyMatch ? 'go' : 'search'}
          onSubmitEditing={({ nativeEvent }) => {
            // The IME can commit a final correction with Return, ahead of the last render.
            if (onlyMatch && nativeEvent.text === query) pick(onlyMatch);
          }}
          accessibilityLabel="Sök ort eller län"
        />
        {query ? (
          <Pressable
            onPress={() => setQuery('')}
            style={({ pressed }) => [styles.clear, pressed && styles.rowPressed]}
            accessibilityRole="button"
            accessibilityLabel="Rensa sökning"
          >
            <Icon name="close" size={18} color={colors.textMuted} />
          </Pressable>
        ) : null}
      </View>
      {children}
      {status && (
        <Text style={[styles.count, plain && styles.countPlain, searching && results.length === 0 && styles.empty]} accessibilityLiveRegion="polite">
          {status}
        </Text>
      )}
      <FlatList
        ref={listRef}
        data={results}
        keyExtractor={(p) => `${p.name}|${p.lat}|${p.lon}`}
        renderItem={renderItem}
        getItemLayout={flexibleRows ? undefined : (_, index) => ({ length: ROW_PITCH, offset: ROW_PITCH * index, index })}
        initialNumToRender={20}
        windowSize={11}
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: space.xxl + bottom }}
        ItemSeparatorComponent={() => <View style={[styles.separator, plain && styles.separatorPlain]} />}
      />
    </View>
  );
}

function makeStyles(colors: SettingsColors) {
  return StyleSheet.create({
    wrap: { flex: 1 },
    searchWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.sm,
      backgroundColor: colors.card,
      borderRadius: radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      paddingStart: space.md,
      marginBottom: space.sm,
    },
    searchInput: { flex: 1, ...type.body, minHeight: touchTarget, color: colors.text, padding: 0, paddingEnd: space.sm },
    clear: { width: touchTarget, height: touchTarget, alignItems: 'center', justifyContent: 'center' },
    count: { ...type.caption, color: colors.textMuted, marginBottom: space.sm, paddingHorizontal: space.xs },
    row: {
      height: ROW_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.md,
      paddingHorizontal: space.lg,
      backgroundColor: colors.card,
      borderRadius: radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    countPlain: { paddingHorizontal: 0 },
    rowSelected: { backgroundColor: colors.highlightSoft, borderColor: colors.highlightText },
    // Out by its own padding, so the names stand under the sheet's title.
    rowPlain: { backgroundColor: 'transparent', borderWidth: 0, borderRadius: radius.sm, marginHorizontal: -space.xs, paddingHorizontal: space.xs },
    rowPlainPressed: { backgroundColor: colors.accentSoft },
    flexibleRow: { height: 'auto', minHeight: ROW_HEIGHT, paddingVertical: space.md },
    rowPressed: { backgroundColor: colors.accentSoft },
    rowText: { flex: 1 },
    rowName: { ...type.body, color: colors.text },
    rowNameSelected: { color: colors.highlightText, fontWeight: '600' },
    rowMeta: { ...type.caption, color: colors.textMuted, marginTop: 2 }, // optical nudge
    separator: { height: space.xs },
    // The same pitch as the cards' gap (getItemLayout counts in it), drawn as a rule.
    separatorPlain: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, marginTop: (space.xs - StyleSheet.hairlineWidth) / 2, height: (space.xs + StyleSheet.hairlineWidth) / 2 },
    empty: { ...type.callout, color: colors.text },
  });
}

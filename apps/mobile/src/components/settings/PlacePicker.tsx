// Browse / search every Swedish tätort (~2,100 places from the bundled
// GeoNames-derived dataset).
//
// Lifted out of (settings)/byt-plats so the introduction can offer "Välj stad i stället"
// inline, on a step, without a router push — the wizard owns its own navigation and a
// picker that pops a route would escape it. The route is now a thin shell around this
// component; both callers get the same search, the same sorting and the same haptic.
//
// Search is normalised so "alm" finds "Älmhult" and "umea" finds "Umeå": the å/ä/ö →
// a/a/o fold + lower-case happens on both query and place name before comparison. The
// list is sorted by population descending so the recognisable big places sit at the top
// when the user just scrolls.
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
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

import { useSettingsColors, type SettingsColors } from '@/components/settings/theme';
import { Icon } from '@/components/ui/Icon';
import { hapticSelection } from '@/lib/haptics';
import type { SwedishPlace } from '@/lib/places/data';
import { countyName, getPlaces } from '@/lib/places/nearest';
import type { NamedLocation } from '@/lib/settings/types';
import { touchTarget } from '@/theme/touch';
import { radius, space, type } from '@/theme/tokens';

/** Lower-case + strip combining marks so å/ä/ö match a/a/o for search. */
function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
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
// ROW_HEIGHT, or offsets drift by space.xs·index and the list mis-scrolls / mis-
// positions the selected city deep in the 2,100-place list.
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
   *  each town, the county alone under the name, no count of the whole register. Same rows,
   *  same pitch, same search. */
  plain?: boolean;
}

export function PlacePicker({ selected, onPick, children, plain }: Props) {
  const places = getPlaces();
  const { width, fontScale } = useWindowDimensions();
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
    // selected city's (or the previous search's) native scroll offset. Skip mount
    // so initialScrollIndex still opens on the city the reader already chose.
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [query]);

  const selectedKey = selected ? keyFor(selected) : null;

  // The 2,100 places are sorted by population descending in data.ts. The
  // filter is a linear pass + fold-compare — at this size that's well under
  // a frame even on a low-end device, no virtualised index needed.
  const results = useMemo(() => {
    const raw = query.trim().toLowerCase();
    const q = fold(raw);
    if (!q) return places;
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
  }, [query, places]);

  // Open on the city that is already chosen. The list is population-sorted, so anyone who
  // did not pick one of the handful of biggest places had their selection rendered — tinted
  // row, check mark — hundreds of rows below the fold, with nothing on screen to say so or
  // to say where. Read only at mount by FlatList, which is the right lifetime: once the
  // user types, the results are theirs to scroll and re-anchoring would fight them.
  // Exact because getItemLayout above gives the list a real pitch to count in. FlatList
  // validates this prop on every render even though it only uses it at mount, so remove it
  // once search narrows the data. Keeping (say) Stockholm's index 7 against a one-row
  // result set is invalid and can make native VirtualizedList attempt an out-of-range
  // initial render while the user is typing.
  const initialIndex = useMemo(() => {
    if (!selectedKey) return undefined;
    const i = places.findIndex(
      (p) => keyFor({ name: p.name, latitude: p.lat, longitude: p.lon }) === selectedKey,
    );
    return i >= 0 ? i : undefined;
  }, [places, selectedKey]);

  // Wrapped text needs measured rows. Put the selected city first in this mode so
  // opening a deep selection does not require guessing hundreds of row heights.
  const data = useMemo(() => {
    if (!flexibleRows || query.trim() || initialIndex === undefined || initialIndex === 0) {
      return results;
    }
    const chosen = places[initialIndex]!;
    return [chosen, ...places.slice(0, initialIndex), ...places.slice(initialIndex + 1)];
  }, [places, flexibleRows, query, initialIndex, results]);

  const pick = (place: SwedishPlace) => {
    if (keyFor({ name: place.name, latitude: place.lat, longitude: place.lon }) !== selectedKey) hapticSelection();
    onPick(place);
  };
  const onlyMatch = results.length === 1 ? results[0] : undefined;

  const renderItem = ({ item }: ListRenderItemInfo<SwedishPlace>): React.ReactElement => {
    const isSelected =
      keyFor({ name: item.name, latitude: item.lat, longitude: item.lon }) === selectedKey;
    return (
      <Pressable
        onPress={() => pick(item)}
        accessibilityRole="button"
        accessibilityLabel={`${item.name}, ${item.county}`}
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
          {plain ? !!item.county && <Text style={styles.rowMeta}>{countyName(item.county)}</Text> : (
            <Text style={styles.rowMeta}>
              {item.county ? `${item.county} · ` : ''}
              {/* NBSP keeps the count and its unit together on one line. */}
              {`${NUMBER_FMT.format(item.population)} inv.`}
            </Text>
          )}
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
          placeholder={plain ? 'Sök ort eller län' : 'Sök stad eller län'}
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          value={query}
          onChangeText={setQuery}
          enterKeyHint={onlyMatch ? 'go' : 'search'}
          onSubmitEditing={({ nativeEvent }) => {
            // The IME can commit a final correction with Return, ahead of the last render.
            if (onlyMatch && nativeEvent.text === query) pick(onlyMatch);
          }}
          accessibilityLabel="Sök stad"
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
      {(!plain || results.length !== places.length) && (
        <Text style={styles.count}>
          {results.length === places.length
            ? `${NUMBER_FMT.format(places.length)} platser i Sverige`
            : `${NUMBER_FMT.format(results.length)} ${results.length === 1 ? 'träff' : 'träffar'}`}
        </Text>
      )}
      <FlatList
        ref={listRef}
        data={data}
        keyExtractor={(p) => `${p.name}|${p.lat}|${p.lon}`}
        renderItem={renderItem}
        getItemLayout={flexibleRows ? undefined : (_, index) => ({ length: ROW_PITCH, offset: ROW_PITCH * index, index })}
        // The first run's list opens at the top: the largest towns are the likeliest answer,
        // and the town it already has is the one being changed.
        initialScrollIndex={flexibleRows || query || plain ? undefined : initialIndex}
        initialNumToRender={20}
        windowSize={11}
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.listContent}
        ItemSeparatorComponent={() => <View style={[styles.separator, plain && styles.separatorPlain]} />}
        ListEmptyComponent={() => (
          <Text style={styles.empty}>Ingen träff</Text>
        )}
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
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      paddingStart: space.md,
      marginBottom: space.sm,
    },
    searchInput: { flex: 1, ...type.body, minHeight: touchTarget, color: colors.text, padding: 0, paddingEnd: space.sm },
    clear: { width: touchTarget, height: touchTarget, alignItems: 'center', justifyContent: 'center' },
    count: { ...type.caption, color: colors.textMuted, marginBottom: space.sm, paddingHorizontal: space.xs },
    listContent: { paddingBottom: space.xxl },
    row: {
      height: ROW_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.md,
      paddingHorizontal: space.lg,
      backgroundColor: colors.card,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    rowSelected: { backgroundColor: colors.highlightSoft, borderColor: colors.highlightText },
    rowPlain: { backgroundColor: 'transparent', borderWidth: 0, borderRadius: radius.sm, paddingHorizontal: space.xs },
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
    empty: { color: colors.textMuted, textAlign: 'center', paddingVertical: space.xl },
  });
}

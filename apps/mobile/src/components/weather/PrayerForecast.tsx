// One day's prayers, each with the weather it will be prayed in.
//
// The row leads with the prayer because that is the question — "what is it like at
// ʿAṣr?" — and gives ONE more reading besides the temperature: whichever of rain and wind
// actually matters at that hour, or nothing. A column of dashes and zeros under a heading
// is a table; the reader came for a forecast.
import { StyleSheet, Text, useWindowDimensions, View, Pressable } from 'react-native';
import type { PrayerTimes } from 'adhan';

import { Icon } from '@/components/ui/Icon';
import { formatTime, PRAYER_LABELS } from '@/lib/prayer-times';
import { prayerTextColorFor } from '@/lib/solar/palette';
import { degrees, type Forecast, signed, type Weather } from '@/lib/weather/forecast';
import { prayerSlots } from '@/lib/weather/hourly';
import { between } from '@/lib/weather/summary';
import { mono, radius, space, type } from '@/theme/tokens';
import { useActiveScheme, useColors } from '@/theme/useColors';
import { touchTarget } from '@/theme/touch';
import { weatherInk } from '@/theme/weather';

import { describe, risk, type Slot, speed, WeatherSymbol, useLargeText } from './parts';

/** Wind worth a place on the row: SMHI's "frisk vind" begins at 8 m/s. */
const FRESH_WIND = 8;

/** The one reading a row gives besides the temperature, or null. */
export function whatMatters(w: Weather): { kind: 'wet' | 'wind'; text: string } | null {
  if ((w.probability ?? 0) >= 20) return { kind: 'wet', text: risk(w) };
  if ((w.wind ?? 0) >= FRESH_WIND) return { kind: 'wind', text: speed(w.wind!) };
  return null;
}

type Props = {
  forecast: NonNullable<Forecast>;
  days: PrayerTimes[];
  /** First and last instant of the rows wanted. */
  from: number;
  until: number;
  heading: string;
  /** Lowest and highest of the day, for the line beside the heading. */
  range?: { low: number; high: number };
  next: Slot | null;
  selected: number | null;
  onSelect: (at: number) => void;
};

export function PrayerForecast({ forecast, days, from, until, heading, range, next, selected, onSelect }: Props) {
  const c = useColors();
  const scheme = useActiveScheme();
  const { wet } = weatherInk[scheme];
  const { fontScale } = useWindowDimensions();
  // Name and time share a line until a long name at large text would push the readings out.
  const stacked = useLargeText();
  const rows = prayerSlots(days, from, until).flatMap(({ key, at }) => {
    const weather = forecast.at(at);
    return weather ? [{ key, at, weather }] : [];
  });
  if (!rows.length) return null;
  return (
    <View style={[styles.card, { backgroundColor: c.surface }]}>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={[type.subhead, { color: c.ink }]}>{heading}</Text>
        {range && (
          <Text style={[type.footnote, mono, { color: c.inkMuted }]}
            accessibilityLabel={'Lägst ' + signed(range.low) + ', högst ' + signed(range.high)}>
            {signed(range.low)}  <Text style={{ color: c.inkFaint }}>till</Text>  {signed(range.high)}
          </Text>
        )}
      </View>
      {rows.map(({ key, at, weather: w }, i) => {
        const name = PRAYER_LABELS[key];
        const time = formatTime(new Date(at));
        const isNext = next?.at === at && next.key === key;
        const chosen = selected === at;
        const matter = whatMatters(w);
        const passing = i ? between(forecast, rows[i - 1]!.at, at) : undefined;
        // Shurūq is a marker, not an obligation: muted, as the dock writes it.
        const nameColor = key === 'sunrise' ? c.inkMuted : prayerTextColorFor(key, scheme);
        return (
          <View key={key + at}>
            {passing && (
              <View style={[styles.passing, { borderColor: c.hairline }]}>
                <Icon name="precipitation" size={14} color={wet} />
                <Text style={[type.caption, mono, { color: wet }]}>{passing}</Text>
              </View>
            )}
            <Pressable accessibilityRole="button" accessibilityState={{ selected: chosen }}
              accessibilityLabel={[isNext ? 'Nästa bön, ' + name : name, time, describe(w)].join(', ')}
              onPress={() => onSelect(at)}
              style={({ pressed }) => [styles.row, { borderColor: c.hairline,
                backgroundColor: pressed ? c.paperSunken : isNext ? c.highlightSoft : chosen ? c.accentSoft : 'transparent' }]}>
              <View style={[styles.prayer, stacked && styles.stacked]}>
                <Text numberOfLines={stacked ? 2 : 1} style={[type.bodyStrong, { color: nameColor, fontWeight: isNext ? '700' : '600' }]}>{name}</Text>
                <Text style={[type.footnote, mono, { color: isNext ? c.highlightText : c.inkMuted }]}>{time}</Text>
              </View>
              <View style={[styles.matter, !stacked && { minWidth: 62 * fontScale }]}>
                {matter && <>
                  <Icon name={matter.kind === 'wet' ? 'precipitation' : 'wind'} size={15} color={matter.kind === 'wet' ? wet : c.inkMuted} />
                  <Text style={[type.footnote, mono, { color: matter.kind === 'wet' ? wet : c.inkMuted }]}>{matter.text}</Text>
                </>}
              </View>
              <WeatherSymbol icon={w.icon} size={24} />
              <Text style={[type.bodyStrong, mono, styles.temperature, { color: c.ink, minWidth: 40 * fontScale }]}>{degrees(w)}</Text>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.xl, overflow: 'hidden' },
  heading: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between',
    columnGap: space.md, paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.md,
  },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: touchTarget,
    paddingVertical: space.sm, paddingHorizontal: space.lg, borderTopWidth: StyleSheet.hairlineWidth,
  },
  prayer: { flex: 1, flexDirection: 'row', alignItems: 'baseline', columnGap: space.sm },
  stacked: { flexDirection: 'column', alignItems: 'flex-start' },
  matter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: space.xs },
  temperature: { textAlign: 'right' },
  passing: {
    flexDirection: 'row', alignItems: 'center', gap: space.xs,
    paddingVertical: space.xs, paddingHorizontal: space.lg, borderTopWidth: StyleSheet.hairlineWidth,
  },
});

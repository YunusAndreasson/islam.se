// The week ahead, a row a day. Friday is named for what happens on it.
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { formatShortDate } from '@/lib/hijri';
import { type Day, signed } from '@/lib/weather/forecast';
import { occasion, weekday } from '@/lib/weather/occasions';
import { hexToLab, labToHex, mixLab } from '@/theme/oklab';
import { mono, radius, space, type } from '@/theme/tokens';
import { useActiveScheme, useColors } from '@/theme/useColors';
import { PRAYER_COLORS } from '@/lib/solar/palette';
import { weatherInk } from '@/theme/weather';

import { risk, useLargeText, WeatherSymbol } from './parts';

/** Rain worth printing on a row that has room for little. */
const LIKELY = 30;

type Props = {
  days: Day[];
  hijriOffset: number;
  /** What a Friday's noon will be like, when the hourly forecast still reaches it. */
  jumuah?: (dayStart: number) => string | undefined;
};

export function Outlook({ days, hijriOffset, jumuah }: Props) {
  const c = useColors();
  const scheme = useActiveScheme();
  const { wet } = weatherInk[scheme];
  const { fontScale } = useWindowDimensions();
  const large = useLargeText();
  if (!days.length) return null;
  const coldest = Math.min(...days.map(d => d.low));
  const warmest = Math.max(...days.map(d => d.high));
  const span = Math.max(1, warmest - coldest);
  // The bar is coloured by the temperature itself, in the hues the prayer lines already
  // carry: ʿIshāʾ's night blue for frost, Ẓuhr's sand around ten degrees, ʿAṣr's amber for heat.
  const cold = hexToLab(PRAYER_COLORS.isha[scheme]);
  const mild = hexToLab(PRAYER_COLORS.dhuhr[scheme]);
  const warm = hexToLab(PRAYER_COLORS.asr[scheme]);
  const tint = (t: number) => labToHex(t < 10 ? mixLab(cold, mild, Math.max(0, (t + 12) / 22)) : mixLab(mild, warm, Math.min(1, (t - 10) / 15)));
  return (
    <View style={[styles.card, { backgroundColor: c.surface }]}>
      <Text accessibilityRole="header" style={[type.subhead, styles.heading, { color: c.ink }]}>Kommande dagar</Text>
      {days.map(day => {
        const name = weekday(day.start);
        const mark = occasion(day.start, hijriOffset);
        const noon = mark?.kind === 'jumuah' ? jumuah?.(day.start) : undefined;
        const left = (day.low - coldest) / span;
        const right = (warmest - day.high) / span;
        const likely = (day.probability ?? 0) >= LIKELY;
        return (
          <View key={day.start} accessible style={[styles.row, large && styles.rowLarge, { borderColor: c.hairline }]}
            accessibilityLabel={[
              name + ' ' + formatShortDate(new Date(day.start)), mark?.label, day.condition,
              'lägst ' + signed(day.low), 'högst ' + signed(day.high),
              day.probability !== undefined && day.probability + ' procents risk för nederbörd',
              noon,
            ].filter(Boolean).join(', ')}>
            <View style={large ? styles.dayLarge : styles.day}>
              <Text numberOfLines={1} style={[type.bodyStrong, { color: c.ink }]}>
                {large ? name[0]!.toUpperCase() + name.slice(1) : name[0]!.toUpperCase() + name.slice(1, 3)}
              </Text>
              {mark && <Text numberOfLines={large ? 2 : 1} style={[type.caption, { color: mark.kind === 'jumuah' || mark.kind === 'eid' ? c.highlightText : c.inkMuted }]}>
                {noon ? mark.label + ' · ' + noon : mark.label}
              </Text>}
            </View>
            <View style={large ? styles.figures : styles.inline}>
              <View style={[styles.risk, { minWidth: 46 * fontScale }]}>
                {likely && <Text style={[type.caption, mono, { color: wet }]}>{risk(day)}</Text>}
              </View>
              <WeatherSymbol icon={day.icon} size={22} />
              <Text style={[type.footnote, mono, styles.number, { color: c.inkMuted, minWidth: 34 * fontScale }]}>{signed(day.low)}</Text>
              <View style={[styles.track, { backgroundColor: c.track }]}>
                <View style={[styles.fill, {
                  left: `${left * 100}%`, right: `${right * 100}%`,
                  backgroundColor: tint((day.low + day.high) / 2),
                  backgroundImage: [{ type: 'linear-gradient', direction: 'to right', colorStops: [{ color: tint(day.low) }, { color: tint(day.high) }] }],
                }]} />
              </View>
              <Text style={[type.bodyStrong, mono, styles.number, { color: c.ink, minWidth: 34 * fontScale }]}>{signed(day.high)}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.xl, overflow: 'hidden' },
  heading: { paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.md },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48,
    paddingVertical: space.sm, paddingHorizontal: space.lg, borderTopWidth: StyleSheet.hairlineWidth,
  },
  // At large text the day and what it is known for take a line, the figures the next.
  rowLarge: { flexDirection: 'column', alignItems: 'stretch', gap: space.xs },
  day: { flex: 1.1, minWidth: 44 },
  dayLarge: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space.sm },
  // The figures: transparent to the row's own layout beside the day, a row of their own under it.
  inline: { display: 'contents' },
  figures: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  risk: { alignItems: 'flex-end' },
  number: { textAlign: 'right' },
  track: { flex: 1, height: 5, borderRadius: radius.round, minWidth: 40 },
  // A day whose low and high round to the same degree still gets a dot of a bar.
  fill: { position: 'absolute', top: 0, bottom: 0, minWidth: 5, borderRadius: radius.round },
});

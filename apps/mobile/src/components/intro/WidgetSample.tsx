// The home-screen widget, drawn in the app from the same payload the real one is built from
// (widget/payload), so the sample cannot show a time the widget would not. The first run and
// the widget guide share it: two drawings had drifted from each other and from the widget.
//
// It is a drawing of another surface: its sizes are the widget's own and are not tiers of
// this app's type scale.
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';

import { useLocation } from '@/lib/location/context';
import { prayerCountdown } from '@/lib/prayer-summary';
import { useSettings } from '@/lib/settings/context';
import { mono, radius, space, type } from '@/theme/tokens';
import { useActiveScheme, useColors } from '@/theme/useColors';
import { buildPayloadAt } from '@/widget/payload';
import { currentFill, widgetInk } from '@/widget/sky';

export type WidgetSize = 'Liten' | 'Mellan' | 'Stor';

/** The drawing's night sky: left, bottom, diameter, opacity. */
const STARS = [[5, 6, 1.3, 0.59], [13, 11, 2, 0.94], [20, 7, 1.1, 0.67], [31, 13, 1.3, 0.59], [37, 8, 1.7, 0.86]] as const;

export function WidgetSample({ now, size = 'Mellan' }: { now: number; size?: WidgetSize }) {
  const c = useColors();
  const scheme = useActiveScheme();
  const { coords, label } = useLocation();
  const { settings } = useSettings();
  const payload = buildPayloadAt(coords, settings, now, label);
  const { hero, sky, solar, note } = payload;
  const small = size === 'Liten';
  const large = size === 'Stor';
  const color = widgetInk[scheme];
  const countdown = hero?.kind === 'arrived' ? hero.then : hero?.atMs == null ? null : prayerCountdown(hero.atMs - now).text;
  const text = (value: string, style?: StyleProp<TextStyle>) => (
    <Text maxFontSizeMultiplier={SAMPLE_TEXT_LIMIT} numberOfLines={1}
      style={[type.caption, mono, styles.shrink, { color: color.muted }, style]}>{value}</Text>
  );

  const altitude = solar?.altitude ?? 0;
  const night = altitude < -12;
  const sun = small ? 17 : 24;
  const horizon = sky && (
    <View style={[styles.horizon, small && styles.smallHorizon, { backgroundColor: sky[scheme][2] }]}>
      {small && night && STARS.map(([left, bottom, d, opacity]) => (
        <View key={left} style={{ position: 'absolute', left, bottom, width: d, height: d,
          borderRadius: radius.round, backgroundColor: sky[scheme][2], opacity }} />
      ))}
      <View style={[styles.sun, { width: sun, height: sun, backgroundColor: sky[scheme][2], transform: [
        { translateX: sun * 0.48 * Math.sin((solar?.hourAngle ?? 0) * Math.PI / 180) },
        { translateY: -sun * 0.55 * Math.max(-0.65, Math.min(1, altitude / 48)) },
        { scale: night ? 0.2 : 0.68 },
      ] }]} />
    </View>
  );
  const ink = { color: color.ink };
  const brass = { color: color.brass, fontWeight: '700' } as const;
  const sunrise = hero?.kind === 'fajrEnd' ? null : payload.rows.find(row => row.isMarker && row.time.length === 5);

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={['Widgeten visar bönetider för ' + label,
        hero ? [hero.label, hero.title, hero.time].filter(Boolean).join(' ') : 'Ingen kommande tid',
        countdown].filter(Boolean).join('. ') + '.'}
      style={[styles.widget, small && styles.small, { backgroundColor: c.paper, borderColor: c.hairline },
        sky && { backgroundImage: [{ type: 'linear-gradient', direction: 'to bottom',
          colorStops: [{ color: sky[scheme][0] }, { color: sky[scheme][1] }] }] }]}
    >
      {!small && <View style={styles.line}>{text(label)}{text(note ?? payload.hijri)}</View>}
      <View style={styles.line}>
        <View style={styles.hero}>
          {hero?.label && text(hero.label)}
          {small ? (
            <>
              <View style={styles.name}>
                <Text maxFontSizeMultiplier={SAMPLE_TEXT_LIMIT} adjustsFontSizeToFit numberOfLines={1}
                  style={[type.headline, styles.grow, ink]}>{hero?.title ?? 'Ingen tid'}</Text>
                {horizon}
              </View>
              {hero && <Text maxFontSizeMultiplier={SAMPLE_TEXT_LIMIT} adjustsFontSizeToFit numberOfLines={1}
                style={[type.title, mono, styles.smallTime, ink]}>{hero.time}</Text>}
            </>
          ) : (
            <Text maxFontSizeMultiplier={SAMPLE_TEXT_LIMIT} adjustsFontSizeToFit numberOfLines={1}
              style={[type.headline, mono, styles.time, ink]}>
              {hero ? `${hero.title}  ${hero.time}` : 'Ingen kommande tid'}
            </Text>
          )}
          {countdown && text(countdown, hero?.kind !== 'arrived' && { color: color.brass })}
        </View>
        {!small && horizon}
      </View>
      {small ? text(label) : (
        <View style={[styles.table, { borderColor: c.hairline }]}>
          <View style={large ? styles.rows : styles.columns}>
            {payload.rows.filter(row => !row.isMarker).map(row => (
              <View key={row.key} style={[styles.cell, large && styles.row, row.isCurrent && { backgroundColor: currentFill[scheme] }]}>
                {text(row.arabic, row.isNext ? brass : row.isCurrent && [ink, styles.current])}
                {text(row.time, row.isNext ? brass : [ink, row.isCurrent && styles.current])}
              </View>
            ))}
          </View>
          {large && (sunrise || payload.tomorrowFajr) && (
            <View style={styles.line}>
              {sunrise && text('Soluppgång ' + sunrise.time)}
              {payload.tomorrowFajr && text('Fajr i morgon ' + payload.tomorrowFajr)}
            </View>
          )}
          {large && <View style={styles.line}>{text('Qibla', [type.bodyStrong, ink])}{text('Kalender', [type.bodyStrong, ink])}</View>}
        </View>
      )}
    </View>
  );
}

// The home screen sets a widget's type, not this page: past this the five times no longer
// fit on the one line the real widget gives them.
const SAMPLE_TEXT_LIMIT = 1.2;

const styles = StyleSheet.create({
  widget: { gap: space.sm, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, padding: space.lg },
  small: { width: 167, minHeight: 167, justifyContent: 'space-between', alignSelf: 'center' },
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.xs },
  shrink: { flexShrink: 1 },
  grow: { flex: 1 },
  hero: { flex: 1, gap: 2 },
  name: { flexDirection: 'row', alignItems: 'center', minHeight: 28, gap: space.xs },
  time: { fontSize: 22, lineHeight: 28 },
  smallTime: { fontSize: 38, lineHeight: 44 },
  horizon: { width: 52, height: 1, alignItems: 'center', justifyContent: 'center' },
  smallHorizon: { width: 44 },
  sun: { borderRadius: radius.round },
  table: { paddingTop: space.xs, borderTopWidth: StyleSheet.hairlineWidth, gap: space.xs },
  columns: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  rows: { gap: 1 },
  cell: { alignItems: 'center', flexGrow: 1, paddingHorizontal: space.xs, paddingVertical: 2, borderRadius: radius.sm },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: space.xs },
  current: { fontWeight: '600' },
});

// The medium home-screen widget, drawn in the app from the same payload the real one is
// built from (widget/payload), so the sample cannot show a time the widget would not.
//
// It is a drawing of another surface: its sizes are the widget's own and are not tiers of
// this app's type scale.
import { StyleSheet, Text, View } from 'react-native';

import { useLocation } from '@/lib/location/context';
import { useSettings } from '@/lib/settings/context';
import { mono, radius, space, type } from '@/theme/tokens';
import { useActiveScheme, useColors } from '@/theme/useColors';
import { buildPayloadAt } from '@/widget/payload';

const SUN = 24;

export function WidgetSample({ now }: { now: number }) {
  const c = useColors();
  const scheme = useActiveScheme();
  const { coords, label } = useLocation();
  const { settings } = useSettings();
  const payload = buildPayloadAt(coords, settings, now, label);
  const sky = payload.sky?.[scheme];
  const ink = { color: c.ink };
  const altitude = payload.solar?.altitude ?? 0;
  const minutes = Math.max(0, Math.round(((payload.nextAtMs ?? now) - now) / 60_000));
  const marker = payload.nextKey === 'sunrise';
  const nextLabel = payload.nextIsTomorrow ? 'Nästa bön i morgon' : marker ? 'Soluppgång' : 'Nästa bön';
  const name = marker ? 'Fajr slutar' : payload.nextArabic;

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Widgeten visar bönetider för ${label}. ${nextLabel} ${name} ${payload.nextTime}.`}
      style={[styles.widget, { backgroundColor: c.paper, borderColor: c.hairline },
        sky && { backgroundImage: [{ type: 'linear-gradient', direction: 'to bottom', colorStops: [{ color: sky[0] }, { color: sky[1] }] }] }]}
    >
      <View style={styles.line}>
        <Text maxFontSizeMultiplier={SAMPLE_TEXT_LIMIT} numberOfLines={1} style={[type.caption, ink, styles.shrink]}>{label}</Text>
        <Text maxFontSizeMultiplier={SAMPLE_TEXT_LIMIT} style={[type.caption, ink]}>{payload.hijri}</Text>
      </View>
      <View style={styles.line}>
        <View style={styles.hero}>
          <Text maxFontSizeMultiplier={SAMPLE_TEXT_LIMIT} style={[type.caption, ink]}>{nextLabel}</Text>
          <Text maxFontSizeMultiplier={SAMPLE_TEXT_LIMIT} adjustsFontSizeToFit numberOfLines={1} style={[type.headline, mono, styles.time, ink]}>{name + '  ' + payload.nextTime}</Text>
          {payload.nextAtMs != null && (
            <Text maxFontSizeMultiplier={SAMPLE_TEXT_LIMIT} style={[type.caption, mono, ink]}>
              om {minutes >= 60 ? Math.floor(minutes / 60) + ' tim ' : ''}{minutes % 60} min
            </Text>
          )}
        </View>
        {sky && (
          <View style={[styles.horizon, { backgroundColor: sky[2] }]}>
            <View style={[styles.sun, { backgroundColor: sky[2], transform: [
              { translateX: SUN * 0.48 * Math.sin((payload.solar?.hourAngle ?? 0) * Math.PI / 180) },
              { translateY: -SUN * 0.55 * Math.max(-0.65, Math.min(1, altitude / 48)) },
              { scale: altitude < -12 ? 0.2 : 0.68 },
            ] }]} />
          </View>
        )}
      </View>
      <View style={[styles.table, { borderColor: c.hairline }]}>
        {payload.nextIsTomorrow && <Text maxFontSizeMultiplier={SAMPLE_TEXT_LIMIT} style={[type.caption, ink]}>I dag</Text>}
        <View style={styles.schedule}>
          {payload.rows.filter(row => !row.isMarker).map(row => (
            <View key={row.key} style={[styles.cell, row.isCurrent && styles.current]}>
              <Text maxFontSizeMultiplier={SAMPLE_TEXT_LIMIT} style={[type.caption, ink, row.isNext && styles.next]}>{row.arabic}</Text>
              <Text maxFontSizeMultiplier={SAMPLE_TEXT_LIMIT} style={[type.caption, mono, ink]}>{row.time}</Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

// The home screen sets a widget's type, not this page: past this the five times no longer
// fit on the one line the real widget gives them.
const SAMPLE_TEXT_LIMIT = 1.2;

const styles = StyleSheet.create({
  widget: { gap: space.sm, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, padding: space.lg },
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.xs },
  shrink: { flexShrink: 1 },
  hero: { flex: 1, gap: 2 },
  time: { fontSize: 22, lineHeight: 28 },
  horizon: { width: 52, height: 1, alignItems: 'center', justifyContent: 'center' },
  sun: { width: SUN, height: SUN, borderRadius: radius.round },
  table: { paddingTop: space.xs, borderTopWidth: StyleSheet.hairlineWidth, gap: space.xs },
  schedule: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  cell: { alignItems: 'center', flexGrow: 1, paddingHorizontal: space.xs, paddingVertical: 2, borderRadius: radius.sm },
  current: { backgroundColor: '#ffffff30' },
  next: { fontWeight: '700' },
});

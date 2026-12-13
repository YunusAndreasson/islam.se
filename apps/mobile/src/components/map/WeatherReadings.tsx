import { StyleSheet, Text, View } from 'react-native';
import { Icon } from '@/components/ui/Icon';
import { degrees, spoken, type Weather } from '@/lib/weather/forecast';
import { mono, space, type } from '@/theme/tokens';
import { useActiveScheme, useColors } from '@/theme/useColors';
import { weatherInk } from '@/theme/weather';

export function WeatherSymbol({ weather: { icon }, size }: { weather: Weather; size: number }) {
  const tones = weatherInk[useActiveScheme()];
  const color = icon === 'sunny' || icon === 'cloudDay' ? tones.sun
    : ['rain', 'storm', 'snow', 'sleet'].includes(icon) ? tones.wet : tones.cloud;
  return <Icon name={icon} color={color} size={size} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />;
}

export function risk(w: Weather) {
  return w.probability === undefined ? '–' : w.probability + ' %';
}

function amount(w: Weather) {
  return w.amount ? String(w.amount).replace('.', ',') + ' mm/h' : '';
}

export function description(w: Weather) {
  return [
    spoken(w),
    w.probability !== undefined && risk(w) + ' risk för nederbörd',
    amount(w),
    w.wind !== undefined && 'vind ' + w.wind + ' m/s',
    w.gust !== undefined && 'byar ' + w.gust + ' m/s',
  ].filter(Boolean).join(', ');
}

export function WeatherReadings({ weather: w, mode }: { weather: Weather; mode: 'trip' | 'hour' | 'prayer' }) {
  const c = useColors();
  const { wet } = weatherInk[useActiveScheme()];
  const trip = mode === 'trip';
  const rain = trip && w.probability !== undefined ? risk(w) : '';
  return (
    <View style={styles.group}>
      <View style={styles.summary}>
        {trip && <>
          <WeatherSymbol weather={w} size={30} />
          <Text style={[type.title, mono, { color: c.ink }]}>{degrees(w)}</Text>
        </>}
        <Text style={[type.body, { color: c.ink, flexShrink: 1 }]}>{w.condition}</Text>
      </View>
      <View style={styles.metrics}>
        {!!(rain || amount(w)) && <View style={styles.value}>
          <Icon name="precipitation" size={18} color={wet} />
          {!!rain && <Text style={[type.footnote, mono, { color: wet }]}>{rain}</Text>}
          {!!amount(w) && <Text style={[type.footnote, mono, { color: wet }]}>{amount(w)}</Text>}
        </View>}
        {mode !== 'prayer' && w.wind !== undefined && <View style={styles.value}>
          <Icon name="wind" size={18} color={c.inkMuted} />
          <Text style={[type.footnote, mono, { color: c.ink }]}>{w.wind} m/s</Text>
        </View>}
        {w.gust !== undefined && <View style={styles.value}>
          <Text style={[type.footnote, { color: c.inkMuted }]}>Byar</Text>
          <Text style={[type.footnote, mono, { color: c.ink }]}>{w.gust} m/s</Text>
        </View>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: space.xs },
  summary: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.md, rowGap: space.xs, justifyContent: 'space-between' },
  value: { flexDirection: 'row', alignItems: 'center', gap: space.xs, flexWrap: 'wrap' },
});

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

export function WeatherReadings({ weather: w }: { weather: Weather }) {
  const c = useColors();
  const tones = weatherInk[useActiveScheme()];
  return (
    <View style={styles.group}>
      <View style={styles.summary}>
        <WeatherSymbol weather={w} size={34} />
        <Text style={[type.title, mono, { color: c.ink }]}>{degrees(w)}</Text>
        <Text style={[type.body, { color: c.ink, flexShrink: 1 }]}>{w.condition}</Text>
      </View>
      <View style={styles.metrics}>
        {([
          ['precipitation', 'Nederbörd', w.probability === undefined ? null : risk(w)],
          ['wind', 'Vind', w.wind === undefined ? null : w.wind + ' m/s'],
          ['gust', 'Byvind', w.gust === undefined ? null : w.gust + ' m/s'],
        ] as const).map(([name, label, value]) => {
          const rain = name === 'precipitation';
          if (!value && !(rain && amount(w))) return null;
          const color = rain ? tones.wet : c.ink;
          return (
            <View key={name} style={styles.metric}>
              <Text style={[type.caption, { color: c.inkMuted }]}>{label}</Text>
              <View style={styles.value}>
                <Icon name={name} size={18} color={color} />
                <Text style={[type.bodyStrong, mono, { color }]}>{value ?? amount(w)}</Text>
              </View>
              {rain && value && !!amount(w) && <Text style={[type.caption, mono, { color }]}>{amount(w)}</Text>}
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: space.sm },
  summary: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  metric: { flexGrow: 1, gap: space.xs },
  value: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
});

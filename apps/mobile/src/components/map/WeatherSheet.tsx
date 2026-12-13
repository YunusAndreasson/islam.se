import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import type { PrayerTimes } from 'adhan';

import { Icon } from '@/components/ui/Icon';
import { ModalBar } from '@/components/ui/ModalBar';
import { formatShortDate } from '@/lib/hijri';
import { formatTime, type LatLng, type NextPrayer, type PrayerKey, PRAYER_LABELS, PRAYER_ORDER } from '@/lib/prayer-times';
import { degrees, spoken, type Forecast, type Weather } from '@/lib/weather/forecast';
import { mono, radius, space, type } from '@/theme/tokens';
import { useActiveScheme, useColors } from '@/theme/useColors';
import { useReadingColumn } from '@/theme/window-layout';

import { weatherInk, sky } from '@/theme/weather';
import { startOfZoneDay } from '@/lib/zone-time';
import { WeatherSky } from './WeatherSky';
import { HourlyWeather } from './HourlyWeather';
import { description, risk, WeatherReadings, WeatherSymbol } from './WeatherReadings';

export function WeatherMark({ weather, compact }: { weather: Weather; compact?: boolean }) {
  const c = useColors();
  const { fontScale } = useWindowDimensions();
  return (
    <View accessible accessibilityLabel={spoken(weather)} style={styles.mark}>
      <Icon name={weather.icon} size={compact ? 16 : 19} color={c.inkMuted} />
      <Text style={[type.caption, styles.number, { color: c.inkMuted },
        !compact && { minWidth: 31 * fontScale, textAlign: 'right' }]}>
        {degrees(weather)}
      </Text>
    </View>
  );
}

type Props = {
  onClose: () => void;
  forecast: Forecast;
  place: string;
  point: LatLng;
  now: number;
  live: boolean;
  times: PrayerTimes;
  previous: PrayerTimes;
  tomorrow: PrayerTimes;
  next: NextPrayer | null;
};

function Journey({ next, now, weather }: { next: NextPrayer; now: number; weather: Weather }) {
  const c = useColors();
  const day = startOfZoneDay(next.at) !== startOfZoneDay(now) ? formatShortDate(new Date(next.at)) + ' · ' : '';
  return (
    <View accessible accessibilityLabel={['Inför ' + PRAYER_LABELS[next.key], day + formatTime(new Date(next.at)),
      'Halvtimmen före bönen', description(weather)].join(', ')}
      style={[styles.card, { backgroundColor: c.surface }]}>
      <View style={styles.heading}>
        <Text style={[type.subhead, { color: c.highlightText }]}>Inför {PRAYER_LABELS[next.key]}</Text>
        <Text style={[type.bodyStrong, mono, { color: c.highlightText }]}>{day}{formatTime(new Date(next.at))}</Text>
      </View>
      <Text style={[type.caption, { color: c.inkMuted }]}>Halvtimmen före bönen</Text>
      <WeatherReadings weather={weather} />
    </View>
  );
}

function PrayerWeather({ times, next, forecast }: Pick<Props, 'times' | 'next'> & { forecast: NonNullable<Forecast> }) {
  const [expanded, expand] = useState<PrayerKey | null>(null);
  const c = useColors();
  const { wet } = weatherInk[useActiveScheme()];
  const { width, fontScale } = useWindowDimensions();
  const stacked = (Math.min(width, 600) - 2*space.lg)/fontScale < 316;
  const rows = PRAYER_ORDER.flatMap(key => {
    const at = times[key].getTime();
    const weather = Number.isFinite(at) && forecast.at(at);
    return weather ? [{ key, at, weather }] : [];
  });
  if (!rows.length) return null;
  return (
    <View style={[styles.table, { backgroundColor: c.surface }]}>
      <View style={[styles.heading, styles.tableTitle]}>
        <Text accessibilityRole="header" style={[type.subhead, { color: c.ink }]}>Vid bönetiderna</Text>
        <View style={styles.legend}>
          <Icon name="precipitation" size={16} color={wet} />
          <Text style={[type.caption, { color: wet }]}>%</Text>
          <Icon name="wind" size={18} color={c.inkMuted} />
          <Text style={[type.caption, { color: c.inkMuted }]}>m/s</Text>
        </View>
      </View>
      {rows.map(({ key, at, weather: w }) => {
        const name = PRAYER_LABELS[key];
        const time = formatTime(new Date(at));
        const active = next?.at === at && next.key === key;
        const open = expanded === key;
        const color = active ? c.highlightText : c.ink;
        return (
          <Pressable key={key} accessibilityRole="button" accessibilityState={{ expanded: open }}
            accessibilityLabel={[active ? 'Nästa bön, ' + name : name, time, description(w)].join(', ')}
            onPress={() => expand(open ? null : key)}
            style={({ pressed }) => [styles.row, { borderColor: c.hairline,
              backgroundColor: pressed ? c.paperSunken : active ? c.highlightSoft : c.surface }]}>
            <View style={[styles.line, stacked && styles.stacked]}>
              <View style={stacked ? styles.heading : styles.name}>
                <Text style={[type.bodyStrong, { color }]}>{name}</Text>
                <Text style={[type.footnote, mono, { color: active ? color : c.inkMuted }]}>{time}</Text>
              </View>
              <View style={[styles.line, { flexWrap: 'wrap' }]}>
                <WeatherSymbol weather={w} size={24} />
                <Text style={[type.bodyStrong, mono, styles.value, { color, minWidth: 42*fontScale }]}>{degrees(w)}</Text>
                <Text style={[type.footnote, mono, styles.value, { color: w.probability ? wet : c.inkMuted, minWidth: 54*fontScale }]}>{risk(w)}</Text>
                <Text style={[type.footnote, mono, styles.value, { color: c.ink, minWidth: 30*fontScale }]}>{w.wind ?? '–'}</Text>
                <Icon name="chevronDown" size={18} color={c.inkMuted} style={open && styles.up} />
              </View>
            </View>
            {open && <WeatherReadings weather={w} />}
          </Pressable>
        );
      })}
    </View>
  );
}

export function WeatherSheet({ onClose, forecast, place, point, now, live, times, previous, tomorrow, next }: Props) {
  const c = useColors();
  const column = useReadingColumn();
  const current = forecast?.at(now);
  const journey = next && forecast?.journey(next.at);
  const date = formatShortDate(new Date(now)) + ' · ' + formatTime(new Date(now));
  return (
    <Modal presentationStyle="pageSheet" animationType="slide" onRequestClose={onClose}>
      <SafeAreaProvider>
        <SafeAreaView style={{ flex: 1, backgroundColor: c.paper }}>
          <View style={styles.bar}>
            <Text accessibilityRole="header" style={[type.headline, styles.name, { color: c.ink }]}>Väder</Text>
            <ModalBar variant="close" fallback="/bonetider" onClose={onClose} />
          </View>
          <ScrollView contentContainerStyle={[column, styles.content]}>
            {forecast && current ? <>
              <View style={[styles.hero, { backgroundColor: sky.shore }]} accessible
                accessibilityLabel={[place, live ? 'Nu' : 'Vald tid', date, spoken(current)].join(', ')}>
                <WeatherSky point={point} now={now} icon={current.icon} />
                <Text style={[type.headline, styles.light]}>{place}</Text>
                <Text style={[type.footnote, styles.light]}>{live ? 'Nu' : 'Vald tid'} · {date}</Text>
                <Text maxFontSizeMultiplier={1.4} style={[styles.temperature, mono, styles.light]}>{degrees(current)}</Text>
                <Text style={[type.subhead, styles.light]}>{current.condition}</Text>
              </View>
              {next && journey && <Journey next={next} now={now} weather={journey} />}
              <HourlyWeather forecast={forecast} now={now} live={live} days={[previous, times, tomorrow]} />
              <PrayerWeather times={times} next={next} forecast={forecast} />
              <Text style={[type.caption, { color: c.inkMuted }]}>
                Prognos från SMHI · {formatShortDate(new Date(forecast.created))} kl. {formatTime(new Date(forecast.created))}{'\n'}
                CC BY 4.0 · Förenklat rutnät och avrundade värden. Temperaturen uppskattas mellan prognostiderna.
              </Text>
            </> : <>
              <Text style={[type.title, { color: c.ink }]}>{place}</Text>
              <Text style={[type.body, { color: c.inkMuted }]}>Prognosen är inte tillgänglig just nu.</Text>
            </>}
          </ScrollView>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', paddingLeft: space.xl },
  content: { paddingHorizontal: space.lg, paddingBottom: space.xxxl, gap: space.md },
  hero: { minHeight: 220, justifyContent: 'center', padding: space.xl, borderRadius: radius.xl, overflow: 'hidden' },
  light: { color: sky.light, textShadowColor: sky.shore, textShadowRadius: 4, maxWidth: '75%' },
  temperature: { fontSize: 72, fontWeight: '400', letterSpacing: -3 },
  mark: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  number: mono,
  card: { padding: space.lg, borderRadius: radius.xl, gap: space.xs },
  heading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: space.sm },
  table: { borderRadius: radius.xl, overflow: 'hidden' },
  tableTitle: { padding: space.lg },
  legend: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  row: { paddingVertical: space.md, paddingHorizontal: space.lg, borderTopWidth: StyleSheet.hairlineWidth, gap: space.md },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  name: { flex: 1 },
  stacked: { flexDirection: 'column', alignItems: 'flex-start' },
  value: { textAlign: 'right' },
  up: { transform: [{ rotate: '180deg' }] },
});

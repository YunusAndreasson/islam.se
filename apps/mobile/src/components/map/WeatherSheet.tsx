import { touchTarget } from '@/theme/touch';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import type { PrayerTimes } from 'adhan';

import { Icon } from '@/components/ui/Icon';
import { ModalBar } from '@/components/ui/ModalBar';
import { formatShortDate } from '@/lib/hijri';
import { formatTime, type LatLng, type NextPrayer, PRAYER_LABELS } from '@/lib/prayer-times';
import { useSettingsClock } from '@/lib/settings/useSettingsClock';
import { degrees, HOUR, spoken, type Forecast, type Weather } from '@/lib/weather/forecast';
import { mono, radius, space, type } from '@/theme/tokens';
import { useActiveScheme, useColors } from '@/theme/useColors';
import { useReadingColumn } from '@/theme/window-layout';

import { weatherInk, sky } from '@/theme/weather';
import { prayerSlots } from '@/lib/weather/hourly';
import { addZoneDays, startOfZoneDay } from '@/lib/zone-time';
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
        !compact && { minWidth: 35 * fontScale, textAlign: 'right' }]}>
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

function Journey({ next, today, start, weather }: { next: NextPrayer; today: number; start: number; weather: Weather }) {
  const c = useColors();
  const arrival = new Date(next.at);
  const from = formatTime(new Date(start));
  const until = formatTime(arrival);
  const arrivalDay = startOfZoneDay(next.at);
  const day = arrivalDay === today ? '' : arrivalDay === addZoneDays(today, 1) ? 'i morgon' : formatShortDate(arrival);
  const title = 'Inför ' + PRAYER_LABELS[next.key];
  const range = from === until ? until : from + '–' + until;
  return (
    <View accessible accessibilityLabel={[title, day, range, description(weather)].filter(Boolean).join(', ')}
      style={[styles.card, { backgroundColor: c.surface }]}>
      <View style={styles.heading}>
        <View style={styles.journeyTitle}>
          <Text style={[type.subhead, { color: c.highlightText }]}>{title}</Text>
          {!!day && <Text style={[type.footnote, { color: c.inkMuted }]}>{day}</Text>}
        </View>
        <Text style={[type.bodyStrong, mono, { color: c.highlightText }]}>{range}</Text>
      </View>
      <WeatherReadings mode="trip" weather={weather} />
    </View>
  );
}

function PrayerWeather({ days, next, forecast, day, heading }: Pick<Props, 'next'> & {
  day: number; heading: string;
  days: PrayerTimes[]; forecast: NonNullable<Forecast>;
}) {
  const [expanded, expand] = useState<string | null>(null);
  const c = useColors();
  const { wet } = weatherInk[useActiveScheme()];
  const { width, fontScale } = useWindowDimensions();
  // The card and page each have horizontal padding. Move readings below
  // the prayer before the name or a negative temperature has to wrap.
  const stacked = (Math.min(width, 600) - 4 * space.lg) / fontScale < 300;
  // A far-northern sunset can belong to yesterday’s prayer schedule but
  // occur after midnight today. Group by the date printed in the header.
  const rows = prayerSlots(days, day, addZoneDays(day, 1) - 1).flatMap(({ key, at }) => {
    const weather = forecast.at(at);
    return weather ? [{ key, at, weather }] : [];
  });
  if (!rows.length) return null;
  return (
    <View style={[styles.table, { backgroundColor: c.surface }]}>
      <Text accessibilityRole="header" style={[type.subhead, styles.tableTitle, { color: c.ink }]}>{heading}</Text>
      {rows.map(({ key, at, weather: w }) => {
        const name = PRAYER_LABELS[key];
        const time = formatTime(new Date(at));
        const active = next?.at === at && next.key === key;
        const id = key + at;
        const open = expanded === id;
        const color = active ? c.highlightText : c.ink;
        const rain = w.probability ? wet : c.inkMuted;
        const chevron = <Icon name="chevronDown" size={18} color={c.inkMuted} style={open && styles.up} />;
        return (
          <Pressable key={id} accessibilityRole="button" accessibilityState={{ expanded: open }}
            accessibilityLabel={[active ? 'Nästa bön, ' + name : name, time, description(w)].join(', ')}
            onPress={() => expand(open ? null : id)}
            style={({ pressed }) => [styles.row, { borderColor: c.hairline,
              backgroundColor: pressed ? c.paperSunken : active ? c.highlightSoft : c.surface }]}>
            <View style={[styles.line, stacked && styles.stacked]}>
              <View style={stacked ? styles.line : styles.name}>
                <Text style={[type.bodyStrong, stacked && styles.name, { color }]}>{name}</Text>
                <Text style={[type.footnote, mono, { color: active ? color : c.inkMuted }]}>{time}</Text>
                {stacked && chevron}
              </View>
              <View style={[styles.line, stacked && styles.readings]}>
                <View style={styles.line}>
                  <WeatherSymbol weather={w} size={24} />
                  <Text style={[type.bodyStrong, mono, styles.value, { color, minWidth: 42 * fontScale }]}>{degrees(w)}</Text>
                </View>
                <View style={[styles.line, styles.rain, !stacked && { minWidth: 62 * fontScale }]}>
                  <Icon name="precipitation" size={16} color={rain} />
                  <Text style={[type.footnote, mono, { color: rain }]}>{risk(w)}</Text>
                </View>
                <Text style={[type.footnote, mono, styles.value, { color: c.inkMuted }, !stacked && { minWidth: 56 * fontScale }]}>
                  {w.wind == null ? '–' : w.wind + ' m/s'}
                </Text>
                {!stacked && chevron}
              </View>
            </View>
            {open && <WeatherReadings mode="prayer" weather={w} />}
          </Pressable>
        );
      })}
    </View>
  );
}

export function WeatherSheet({ onClose, forecast, place, point, now, live, times, previous, tomorrow, next }: Props) {
  const c = useColors();
  const column = useReadingColumn();
  const days = [previous, times, tomorrow];
  // The map clock can be parked on a prayer. Keep the hero on wall time
  // and leave the selected forecast available in the hourly and prayer rows.
  const wallClock = useSettingsClock(!live);
  const currentTime = live ? now : wallClock.getTime();
  const current = forecast?.at(currentTime);
  const day = startOfZoneDay(now);
  const today = startOfZoneDay(currentTime);
  const tomorrowStart = addZoneDays(today, 1);
  const heading = day === today ? 'I dag' : day === tomorrowStart ? 'I morgon' : formatShortDate(new Date(day));
  // Selecting a prayer previews the walk leading up to it. In live mode
  // only include the part of the trip that is still ahead.
  const start = next && !live && now === next.at ? next.at - HOUR/2 : now;
  const journey = next && forecast?.journey(next.at, start);
  const [details, setDetails] = useState(false);
  return (
    <Modal presentationStyle="pageSheet" animationType="slide" onRequestClose={onClose}>
      <SafeAreaProvider>
        <SafeAreaView style={{ flex: 1, backgroundColor: c.paper }}>
          <View style={styles.bar}>
            <Text accessibilityRole="header" accessibilityLabel={'Väder · ' + place}
              style={[type.headline, styles.name, { color: c.ink }]}>{place}</Text>
            <ModalBar variant="close" fallback="/bonetider" onClose={onClose} />
          </View>
          <ScrollView contentContainerStyle={[column, styles.content]}>
            {forecast && current ? <>
              <View style={[styles.hero, { backgroundColor: sky.shore }]} accessible
                accessibilityLabel={[place, 'Just nu', spoken(current)].join(', ')}>
                <WeatherSky point={point} now={currentTime} icon={current.icon} />
                <Text style={[type.footnote, styles.light]}>Just nu</Text>
                <Text maxFontSizeMultiplier={1.4} style={[styles.temperature, mono, styles.light]}>{degrees(current)}</Text>
                <Text style={[type.subhead, styles.light]}>{current.condition}</Text>
              </View>
              {next && journey && <Journey next={next} today={today} start={Math.max(start, next.at - HOUR/2)} weather={journey} />}
              <HourlyWeather key={place} forecast={forecast} now={now} live={live} days={days} />
              <PrayerWeather key={place + day} day={day} heading={heading} days={days} next={next} forecast={forecast} />
              {day === today && (
                <PrayerWeather key={place + tomorrowStart} day={tomorrowStart} heading="I morgon"
                  days={days} next={next} forecast={forecast} />
              )}
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: details }}
                onPress={() => setDetails(!details)} style={({ pressed }) => [styles.source, pressed && { opacity: 0.6 }]}>
                <Text style={[type.caption, { color: c.inkMuted, flexShrink: 1 }]}>
                  SMHI · {formatShortDate(new Date(forecast.created))} {formatTime(new Date(forecast.created))} · CC BY 4.0
                </Text>
                <Icon name="chevronDown" size={16} color={c.inkMuted} style={details && styles.up} />
              </Pressable>
              {details && <Text style={[type.caption, { color: c.inkMuted }]}>
                Förenklat rutnät och avrundade värden. Temperaturen uppskattas mellan prognostiderna.
                Inför bönen visas temperaturen vid ankomst och de högsta värdena för nederbörd och vind under resan.
              </Text>}
            </> : <>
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
  hero: { minHeight: 196, justifyContent: 'center', padding: space.xl, borderRadius: radius.xl, overflow: 'hidden' },
  light: { color: sky.light, textShadowColor: sky.shore, textShadowRadius: 4, maxWidth: '75%' },
  temperature: { fontSize: 72, fontWeight: '400', letterSpacing: -3 },
  mark: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  number: mono,
  card: { padding: space.lg, borderRadius: radius.xl, gap: space.xs },
  heading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: space.sm },
  table: { borderRadius: radius.xl, overflow: 'hidden' },
  tableTitle: { padding: space.lg },
  journeyTitle: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: space.sm },
  rain: { justifyContent: 'flex-end' },
  readings: { flexWrap: 'wrap', justifyContent: 'space-between', gap: space.sm },
  row: { paddingVertical: space.md, paddingHorizontal: space.lg, borderTopWidth: StyleSheet.hairlineWidth, gap: space.md },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  name: { flex: 1 },
  stacked: { flexDirection: 'column', alignItems: 'stretch', gap: space.sm },
  value: { textAlign: 'right' },
  source: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs, minHeight: touchTarget },
  up: { transform: [{ rotate: '180deg' }] },
});

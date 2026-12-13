import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Canvas, Path } from 'react-native-skia';
import type { PrayerTimes } from 'adhan';
import { Icon } from '@/components/ui/Icon';
import { formatShortDate } from '@/lib/hijri';
import { formatTime, PRAYER_LABELS } from '@/lib/prayer-times';
import { degrees, type Forecast } from '@/lib/weather/forecast';
import { hourlyForecast, prayerMarkers } from '@/lib/weather/hourly';
import { mono, radius, space, type } from '@/theme/tokens';
import { useActiveScheme, useColors } from '@/theme/useColors';
import { weatherInk } from '@/theme/weather';
import { description, risk, WeatherReadings, WeatherSymbol } from './WeatherReadings';

type Props = { forecast: NonNullable<Forecast>; now: number; live: boolean; days: PrayerTimes[] };

export function HourlyWeather({ forecast, now, live, days }: Props) {
  const c = useColors();
  const { wet } = weatherInk[useActiveScheme()];
  const { fontScale, width } = useWindowDimensions();
  const [selected, select] = useState<number | null>(null);
  const samples = hourlyForecast(forecast, now);
  if (samples.length < 2) return null;
  const active = samples.find(({ at, weather }, i) => weather && (i ? at : 0) === selected);
  const times = samples.map(({ at }) => formatTime(new Date(at)));
  const dates = samples.map(({ at }) => formatShortDate(new Date(at)));
  const cell = Math.max(54 * fontScale, (Math.min(width, 600) - 2*space.lg) / 6.35);
  const temperatures = samples.flatMap(s => s.weather ? [s.weather.temperature] : []);
  const high = Math.max(...temperatures);
  const low = Math.min(...temperatures);
  const mid = (high + low)/2;
  const graphTop = 42*fontScale + 40;
  const graphBottom = graphTop + 40;
  const wetHours = samples.some(s => (s.weather?.probability ?? 0) > 0);
  const x = (i: number) => (i + 0.5) * cell;
  const y = (t: number) => graphTop + 20 + (mid-t) * 40/Math.max(4, high-low);
  const curve = samples.map(({ weather }, i) => {
    if (!weather) return '';
    const prev = samples[i-1]?.weather;
    const end = x(i) + ' ' + y(weather.temperature);
    const center = i * cell;
    return prev ? 'C' + center + ' ' + y(prev.temperature) + ' ' + center + ' ' + y(weather.temperature) + ' ' + end : 'M' + end;
  }).join('');
  // Share the prayer label lanes with day changes. The first hour of the
  // new civil day need not be 00:00 when clocks change at midnight.
  const markers = [
    ...prayerMarkers(days, now, samples[samples.length-1]!.at).map(({ key, at, index }) => ({
      label: PRAYER_LABELS[key], at, index, isDate: false,
    })),
    ...samples.flatMap(({ at }, i) => i && dates[i] !== dates[i - 1]
      ? [{ label: dates[i]!, at, index: i - 0.5, isDate: true }] : []),
  ].sort((a, b) => a.index - b.index);
  const chartWidth = cell*samples.length;
  const chartHeight = graphBottom + (wetHours ? 34 + 20*fontScale : space.md);
  // Separate closely spaced prayer names without moving their time ticks.
  const ends: number[] = [];
  const labels = markers.map(marker => {
    const labelWidth = Math.max(34, marker.label.length * 7 + 8)*fontScale;
    const left = Math.max(0, Math.min(chartWidth - labelWidth, x(marker.index)-labelWidth/2));
    const free = ends.findIndex(end => end <= left);
    const lane = free < 0 ? ends.length : free;
    ends[lane] = left + labelWidth;
    return { ...marker, left, lane, labelWidth };
  });
  return (
    <View style={[styles.card, { backgroundColor: c.surface }]}>
      <View style={styles.title}>
        <Text accessibilityRole="header" style={[type.subhead, { color: c.ink }]}>Timvis</Text>
        {wetHours && <View style={styles.legend}>
          <Icon name="precipitation" size={16} color={wet} />
          <Text style={[type.caption, { color: wet }]}>%</Text>
        </View>}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} directionalLockEnabled>
        <View style={{ width: chartWidth, height: chartHeight + ends.length*20*fontScale }}>
          {active && <View style={[styles.selection, { width: cell, height: chartHeight,
            left: samples.indexOf(active)*cell, backgroundColor: c.accentSoft }]} />}
          {labels.map(({ at, label, index, left, lane, labelWidth, isDate }) => (
            <View key={label+at} pointerEvents="none" style={StyleSheet.absoluteFill}>
              <View style={[styles.rule, { left: x(index), top: 0, height: chartHeight, backgroundColor: isDate ? c.inkMuted : c.border }]} />
              <Text accessibilityLabel={isDate ? label : label + ' ' + formatTime(new Date(at))}
                style={[type.micro, styles.prayer, { color: isDate ? c.inkMuted : c.accent, left, width: labelWidth, top: chartHeight + lane*20*fontScale }]}>
                {label}
              </Text>
            </View>
          ))}
          <Canvas pointerEvents="none" style={{ width: chartWidth, height: graphBottom + space.sm }}>
            <Path path={curve} style="stroke" strokeWidth={2} color={c.accent} />
          </Canvas>
          {samples.map(({ weather: w, at }, i) => {
            const id = i === 0 ? 0 : at;
            const time = live && !i ? 'Nu' : times[i]!;
            const repeated = time === times[i-1] ? 2 : time === times[i+1] ? 1 : 0;
            const clock = repeated ? time + (repeated === 1 ? '¹' : '²') : time;
            const spokenTime = repeated ? time + (repeated === 1 ? ' första gången' : ' andra gången') : time;
            const chosen = !!w && selected === id;
            const top = w ? y(w.temperature) : 0;
            const barHeight = 22 * (w?.probability ?? 0) / 100;
            return (
              <Pressable key={id} accessibilityRole="button" disabled={!w} accessibilityState={{ selected: chosen, disabled: !w }}
                accessibilityLabel={[spokenTime, dates[i], w ? description(w) : 'Prognos saknas'].join(', ')}
                onPress={() => select(chosen ? null : id)}
                style={({ pressed }) => [styles.cell, { width: cell, height: chartHeight, left: i*cell },
                  pressed && { opacity: 0.6 }]}>
                <Text style={[type.caption, mono, { color: !i || chosen ? c.accent : c.inkMuted }]}>{clock}</Text>
                {w ? <>
                  <WeatherSymbol weather={w} size={24} />
                  <Text style={[type.bodyStrong, mono, styles.absolute, { top: top-23*fontScale-5, color: c.ink }]}>{degrees(w)}</Text>
                  <View style={[styles.dot, { top: top-4, backgroundColor: !i || chosen ? c.accent : c.surface, borderColor: c.accent }]} />
                  {wetHours && <>
                    {!!w.probability && <View style={[styles.bar, { height: barHeight, top: graphBottom + 29 - barHeight, backgroundColor: wet }]} />}
                    <Text style={[type.caption, mono, styles.absolute, { top: graphBottom+32, color: w.probability ? wet : c.inkMuted }]}>{risk(w)}</Text>
                  </>}
                </> : <Text style={{ color: c.inkMuted }}>–</Text>}
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
      {active?.weather && <View style={[styles.detail, { borderColor: c.hairline }]}>
        <Text style={[type.label, { color: c.accent }]}>{formatShortDate(new Date(active.at))} · {formatTime(new Date(active.at))}</Text>
        <WeatherReadings mode="hour" weather={active.weather} />
      </View>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { paddingVertical: space.lg, borderRadius: radius.xl, overflow: 'hidden', gap: space.md },
  title: { paddingHorizontal: space.lg, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center' },
  legend: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  selection: { position: 'absolute', borderRadius: radius.md },
  cell: { position: 'absolute', top: 0, alignItems: 'center', gap: space.xs, borderRadius: radius.md },
  absolute: { position: 'absolute' },
  dot: { position: 'absolute', width: 8, height: 8, borderRadius: radius.round, borderWidth: 2 },
  bar: { position: 'absolute', width: 24, borderRadius: 2, opacity: 0.78 },
  rule: { position: 'absolute', width: 1 },
  prayer: { position: 'absolute', textAlign: 'center' },
  detail: { marginHorizontal: space.lg, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space.md, gap: space.xs },
});

// The next twenty-four hours on one line, read against the prayers.
//
// Along the top runs the sky itself — the same colours as the scene above, sampled through
// the day — so dawn and dusk are where the eye finds them, and Fajr, Shurūq, Maghrib and
// ʿIshāʾ stand exactly on the edges of the light. Under it the temperature, and under that
// what falls. Drag along it and the whole screen follows the cursor.
import { useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { Canvas, LinearGradient, Path, RoundedRect, vec } from 'react-native-skia';
import { scheduleOnRN } from 'react-native-worklets';
import type { PrayerTimes } from 'adhan';

import { hapticSelection } from '@/lib/haptics';
import { formatTime, type LatLng, PRAYER_LABELS } from '@/lib/prayer-times';
import { prayerColorFor, prayerTextColorFor } from '@/lib/solar/palette';
import { degrees, HOUR, type Forecast } from '@/lib/weather/forecast';
import { hourlyForecast, prayerSlots } from '@/lib/weather/hourly';
import { weekday } from '@/lib/weather/occasions';
import { skyBand, sunAt } from '@/lib/weather/sky-model';
import { startOfZoneDay } from '@/lib/zone-time';
import { hexToRgba } from '@/theme/rgba';
import { card, mono, radius, space, type } from '@/theme/tokens';
import { useActiveScheme, useColors } from '@/theme/useColors';
import { weatherInk } from '@/theme/weather';
import { canvasColor, canvasPalette } from '@/theme/wide-color';

import { describe, type Slot } from './parts';

const PAD = space.lg;
const RIBBON = 8;
const CHART = 54;
const BARS = 20;
// The cursor takes a prayer's exact time when it is this close to its mark.
const SNAP = 9;
const QUARTER = HOUR / 4;

type Props = {
  forecast: NonNullable<Forecast>;
  point: LatLng;
  now: number;
  /** Where the strip begins when the reader has gone past its first day; null = now. */
  origin: number | null;
  /** The instant the screen is describing, or null while it follows the clock. */
  selected: number | null;
  onSelect: (at: number | null) => void;
  days: PrayerTimes[];
  next: Slot | null;
  fajrAngle?: number;
  ishaAngle?: number;
};

export function DayStrip(props: Props) {
  const c = useColors();
  const [width, setWidth] = useState(0);
  // Fewer than three hours of forecast is not a day to draw.
  const from = props.origin ?? Math.floor(props.now / QUARTER) * QUARTER;
  if (hourlyForecast(props.forecast, from).filter(sample => sample.weather).length < 3) return null;
  return (
    <View testID="day-strip" style={[styles.card, { backgroundColor: c.surface }]} onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
      {width > 0 && <Strip {...props} width={width} />}
    </View>
  );
}

/** How far the chart's own labels follow the reader's text size. */
const CHART_TEXT = 1.5;

function Strip({ forecast, point, now, origin, selected, onSelect, days, next, fajrAngle, ishaAngle, width }: Props & { width: number }) {
  const c = useColors();
  const paint = canvasPalette(c);
  const scheme = useActiveScheme();
  const { wet } = weatherInk[scheme];
  // ⚠️ A chart's labels sit at measured places between its marks, so their growth is capped:
  // at twice the size "12:15" wrapped under the axis and six prayer names needed six lanes.
  // Everything this card says is also in the rows below it, at the reader's full size.
  const fontScale = Math.min(useWindowDimensions().fontScale, CHART_TEXT);
  const lastSnap = useRef<number | null>(null);

  // The strip starts on the quarter hour: re-laying it every minute would slide every
  // mark a hair to the left under a resting finger.
  const from = origin ?? Math.floor(now / QUARTER) * QUARTER;
  const samples = useMemo(() => hourlyForecast(forecast, from), [forecast, from]);
  const until = samples.length ? samples[samples.length - 1]!.at : from;
  const { latitude, longitude } = point;

  const ribbon = useMemo(() => {
    const colors: string[] = [];
    const positions: number[] = [];
    const steps = Math.max(2, Math.round((until - from) / (HOUR / 2)));
    for (let i = 0; i <= steps; i++) {
      const at = from + (until - from) * i / steps;
      const sun = sunAt(latitude, longitude, at);
      const w = forecast.at(at);
      colors.push(canvasColor(skyBand({ altitude: sun.altitude, hourAngle: sun.hourAngle, cloud: w?.cloud, code: w?.code, fajrAngle, ishaAngle })));
      positions.push(i / steps);
    }
    return { colors, positions };
  }, [forecast, from, until, latitude, longitude, fajrAngle, ishaAngle]);

  const marks = useMemo(() => prayerSlots(days, from, until), [days, from, until]);

  const known = samples.flatMap(s => (s.weather ? [{ at: s.at, weather: s.weather }] : []));

  const inner = Math.max(1, width - 2 * PAD);
  const x = (at: number) => PAD + (at - from) / (until - from) * inner;

  // Prayer names share lanes above the ribbon: a Swedish winter puts four of them in five hours.
  const lane = 16 * fontScale;
  const ends: number[] = [];
  const labels = marks.map(({ key, at }) => {
    const label = PRAYER_LABELS[key];
    const labelWidth = (label.length * 6.6 + 6) * fontScale;
    const left = Math.max(PAD - 4, Math.min(width - PAD + 4 - labelWidth, x(at) - labelWidth / 2));
    const free = ends.findIndex(end => end <= left);
    const row = free < 0 ? ends.length : free;
    ends[row] = left + labelWidth + 4;
    return { key, at, label, left, labelWidth, row };
  });
  const lanes = Math.max(1, ends.length);
  const ribbonTop = lanes * lane + space.xs;
  const chartTop = ribbonTop + RIBBON + 22 * fontScale + space.sm;
  const chartBottom = chartTop + CHART;

  const temps = known.map(({ weather }) => weather.temperature);
  const high = Math.max(...temps);
  const low = Math.min(...temps);
  const middle = (high + low) / 2;
  const y = (t: number) => chartTop + CHART / 2 + (middle - t) * (CHART - 10) / Math.max(5, high - low);

  // The lowest temperature is written under the curve. Its line is kept even while the cursor
  // hides the label, so the card does not change height under the finger.
  const lowTop = y(low) + 5;
  const barsTop = high === low ? chartBottom : Math.max(chartBottom, lowTop + type.caption.lineHeight * fontScale);
  const wetHours = known.some(({ weather }) => (weather.probability ?? 0) >= 20 || !!weather.amount);
  const barsBottom = barsTop + (wetHours ? BARS + space.xs : 0);
  const axisTop = barsBottom + space.xs;
  const height = axisTop + 18 * fontScale;

  // A smooth line through every hour: Catmull–Rom, written as cubic Béziers.
  const points = known.map(({ at, weather }) => ({ px: x(at), py: y(weather.temperature) }));
  let curve = 'M' + points[0]!.px + ' ' + points[0]!.py;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)]!, p1 = points[i]!, p2 = points[i + 1]!, p3 = points[Math.min(points.length - 1, i + 2)]!;
    curve += 'C' + (p1.px + (p2.px - p0.px) / 6) + ' ' + (p1.py + (p2.py - p0.py) / 6) + ' '
      + (p2.px - (p3.px - p1.px) / 6) + ' ' + (p2.py - (p3.py - p1.py) / 6) + ' ' + p2.px + ' ' + p2.py;
  }
  const area = curve + 'V' + chartBottom + 'H' + points[0]!.px + 'Z';

  const cursorAt = Math.min(until, Math.max(from, selected ?? now));
  const cursorWeather = forecast.at(cursorAt);
  const cursorX = x(cursorAt);
  const live = selected === null;
  const highest = known.find(({ weather }) => weather.temperature === high)!;
  const lowest = known.findLast(({ weather }) => weather.temperature === low)!;
  // The cursor's own reading stands beside its line, on the side with more room.
  const readingRight = cursorX < width - PAD - 50;
  const readingMiddle = readingRight ? cursorX + 28 : cursorX - 28;
  // An extreme is named unless the cursor's line, or its reading, is where the name would go.
  const extremes = high === low ? [] : [highest, lowest].filter(({ at, weather }) =>
    Math.abs(x(at) - cursorX) > 30 * fontScale
    && (weather.temperature !== high || Math.abs(x(at) - readingMiddle) > 50 * fontScale));

  // Hours worth printing: every sixth, and midnight under the name of the day it opens.
  const ticks = known.flatMap(({ at }) => {
    if (at % HOUR) return [];
    const clock = formatTime(new Date(at));
    if (Number(clock.slice(0, 2)) % 6 || clock.slice(3) !== '00') return [];
    const midnight = startOfZoneDay(at) === at;
    return [{ at, label: midnight ? weekday(at).slice(0, 3) : clock.slice(0, 2), midnight }];
  }).filter(({ at }) => x(at) > PAD + 24 * fontScale && Math.abs(x(at) - cursorX) > 30 * fontScale);

  function scrub(position: number) {
    const at = from + Math.min(1, Math.max(0, (position - PAD) / inner)) * (until - from);
    const near = marks.find(mark => Math.abs(x(mark.at) - position) <= SNAP);
    if (near && lastSnap.current !== near.at) hapticSelection();
    lastSnap.current = near?.at ?? null;
    // The left edge is the present: letting go there hands the screen back to the clock.
    const next = near ? near.at
      : origin === null && position <= PAD + 6 ? null : Math.max(now + 1, Math.round(at / QUARTER) * QUARTER);
    // A finger moves every frame; the cursor has ninety-six places to be.
    if (next !== selected) onSelect(next);
  }
  const pan = usePanGesture({
    maxPointers: 1,
    // Sideways only, so the page under the strip still scrolls.
    activeOffsetX: [-8, 8],
    failOffsetY: [-14, 14],
    onUpdate: (e) => { scheduleOnRN(scrub, e.x); },
  });

  const spokenTime = live ? 'Nu' : formatTime(new Date(cursorAt));
  return (
        <GestureDetector gesture={pan}>
          <Pressable
            accessible accessibilityRole="adjustable" accessibilityLabel="Dygnet"
            accessibilityHint="Svep uppåt eller nedåt för att flytta en timme"
            accessibilityValue={{ text: [spokenTime, cursorWeather ? describe(cursorWeather) : 'Prognos saknas'].join(', ') }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={({ nativeEvent }) => {
              const step = nativeEvent.actionName === 'increment' ? HOUR : -HOUR;
              const target = Math.floor((cursorAt + step) / HOUR) * HOUR;
              onSelect(target <= now ? null : Math.min(until, target));
            }}
            onPress={({ nativeEvent }) => scrub(nativeEvent.locationX)}
            style={{ height }}>
            <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
              <Path path={area}>
                <LinearGradient start={vec(0, chartTop)} end={vec(0, chartBottom)} colors={[hexToRgba(paint.accent, 0.16), hexToRgba(paint.accent, 0)]} />
              </Path>
              {marks.map(({ key, at }) => (
                <Path key={key + at} path={'M' + x(at) + ' ' + (ribbonTop + RIBBON + 2) + 'V' + barsBottom} style="stroke" strokeWidth={1}
                  color={key === 'sunrise' ? paint.inkFaint : canvasColor(prayerColorFor(key, scheme))} opacity={key === 'sunrise' ? 0.5 : 0.7} />
              ))}
              {wetHours && known.map(({ at, weather }) => {
                // Full height at 4 mm/h, where SMHI's "kraftigt regn" begins.
                const share = Math.min(1, (weather.amount ?? 0) / 4);
                const tall = weather.amount ? 3 + share * (BARS - 3) : (weather.probability ?? 0) >= 20 ? 2 : 0;
                if (!tall || at - HOUR < from - HOUR / 2) return null;
                const left = Math.max(PAD, x(at - HOUR)) + 1;
                return <RoundedRect key={at} x={left} y={barsBottom - tall} width={Math.max(1, x(at) - left - 1)} height={tall}
                  r={1.5} color={canvasColor(wet)} opacity={0.3 + 0.7 * (weather.probability ?? 50) / 100} />;
              })}
              <Path path={curve} style="stroke" strokeWidth={2} strokeCap="round" strokeJoin="round" color={paint.accent} />
              <RoundedRect x={PAD} y={ribbonTop} width={inner} height={RIBBON} r={RIBBON / 2}>
                <LinearGradient start={vec(PAD, 0)} end={vec(PAD + inner, 0)} colors={ribbon.colors} positions={ribbon.positions} />
              </RoundedRect>
              <Path path={'M' + cursorX + ' ' + (ribbonTop - 2) + 'V' + barsBottom} style="stroke" strokeWidth={1.5} color={paint.ink} />
            </Canvas>
            {/* Drawn, never touched: a press reports its x from the view it lands on, so a tap on
                »Maghrib« would otherwise read as one at the far left of the day.
                The canvas knows no writing direction, so its labels must not either: on a phone set to
                Arabic, `left` would mean right and every time would land on the wrong side of the day. */}
            <View pointerEvents="none" style={styles.overlay}>
            {labels.map(({ key, at, label, left, labelWidth, row }) => (
              <Text maxFontSizeMultiplier={CHART_TEXT} key={key + at} numberOfLines={1} style={[type.micro, styles.label, {
                left, width: labelWidth, top: (lanes - 1 - row) * lane,
                color: key === 'sunrise' ? c.inkMuted : prayerTextColorFor(key, scheme),
                fontWeight: next?.at === at && next.key === key ? '700' : '500',
              }]}>{label}</Text>
            ))}
            {extremes.map(({ at, weather }) => (
              <View key={at} style={[styles.extreme, { left: x(at) - 24 * fontScale, width: 48 * fontScale,
                top: weather.temperature === high ? y(high) - 20 * fontScale : lowTop }]}>
                <Text maxFontSizeMultiplier={CHART_TEXT} style={[type.caption, mono, styles.ground, { color: c.inkMuted, backgroundColor: c.surface }]}>{degrees(weather)}</Text>
              </View>
            ))}
            {cursorWeather && <>
              <View style={[styles.dot, { left: cursorX - 5, top: y(cursorWeather.temperature) - 5, backgroundColor: c.surface, borderColor: c.ink }]} />
              {/* Beside the line, never on it: on the side with more room. */}
              <Text maxFontSizeMultiplier={CHART_TEXT} style={[type.label, mono, styles.reading, styles.ground, { color: c.ink, backgroundColor: c.surface, top: ribbonTop + RIBBON + 3 },
                readingRight ? { left: cursorX + 4 } : { right: width - cursorX + 4 }]}>
                {degrees(cursorWeather)}
              </Text>
            </>}
            {ticks.map(({ at, label, midnight }) => (
              <Text maxFontSizeMultiplier={CHART_TEXT} key={at} style={[type.micro, mono, styles.label, { color: midnight ? c.inkMuted : c.inkFaint, left: x(at) - 20 * fontScale, width: 40 * fontScale, top: axisTop }]}>{label}</Text>
            ))}
            <Text maxFontSizeMultiplier={CHART_TEXT} style={[type.micro, mono, styles.label, { color: c.ink, fontWeight: '700', width: 56 * fontScale,
              left: Math.max(PAD - 8, Math.min(width - PAD + 8 - 56 * fontScale, cursorX - 28 * fontScale)), top: axisTop }]}>
              {live ? 'Nu' : formatTime(new Date(cursorAt))}
            </Text>
            </View>
          </Pressable>
        </GestureDetector>
  );
}


const styles = StyleSheet.create({
  card: { ...card, paddingVertical: space.lg },
  overlay: { ...StyleSheet.absoluteFill, direction: 'ltr' },
  label: { position: 'absolute', textAlign: 'center' },
  reading: { position: 'absolute' },
  extreme: { position: 'absolute', alignItems: 'center' },
  // On the card's own ground, so a prayer's hairline behind it does not strike it through.
  ground: { paddingHorizontal: 3, borderRadius: radius.sm },
  dot: { position: 'absolute', width: 10, height: 10, borderRadius: radius.round, borderWidth: 2 },
});

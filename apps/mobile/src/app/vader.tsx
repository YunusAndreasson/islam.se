// Väder — the forecast, read the way this app reads a day: through its prayers.
//
// One instant is on show at a time. It is the present until the reader moves it — along the
// day strip, or by pressing a prayer — and then the scene, the numerals and the walk all
// describe that instant. The sky in the scene is the sky that sets the prayer times, so
// moving the cursor to Maghrib puts the Sun on the ridge.
//
// Opened from the weather disc on the map. If the map was showing a looked-up town, or was
// parked on a prayer, this opens on the same town and the same prayer (`lat`/`lon`/`plats`,
// `at`).
import { Coordinates } from 'adhan';
import { useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { InstrumentSheet } from '@/components/ui/InstrumentSheet';
import { HilalSkyRow, Readings, WalkCard, WeatherDua } from '@/components/weather/cards';
import { DayStrip } from '@/components/weather/DayStrip';
import { Outlook } from '@/components/weather/Outlook';
import { describe } from '@/components/weather/parts';
import { PrayerForecast } from '@/components/weather/PrayerForecast';
import { WeatherScene } from '@/components/weather/WeatherScene';
import { hapticSelection } from '@/lib/haptics';
import { formatShortDate } from '@/lib/hijri';
import { useLocation } from '@/lib/location/context';
import { hilalWatch } from '@/lib/moon/hilal-watch';
import { isValidLatLng } from '@/lib/coordinates';
import { buildParams, computePrayerTimes, formatTime, type LatLng, PRAYER_LABELS } from '@/lib/prayer-times';
import { useSettings } from '@/lib/settings/context';
import { useSettingsClock } from '@/lib/settings/useSettingsClock';
import { dhikrFor } from '@/lib/weather/adhkar';
import { feelsLike, range } from '@/lib/weather/derive';
import { degrees, HOUR, signed } from '@/lib/weather/forecast';
import { hilalSky } from '@/lib/weather/hilal-sky';
import { prayerSlots } from '@/lib/weather/hourly';
import { weekday } from '@/lib/weather/occasions';
import { ahead, walk } from '@/lib/weather/summary';
import { useWeather } from '@/lib/weather/useWeather';
import { addZoneDays, startOfZoneDay, zonePrayerDate } from '@/lib/zone-time';
import { hexToRgba } from '@/theme/rgba';
import { mono, radius, space, type } from '@/theme/tokens';
import { touchTarget } from '@/theme/touch';
import { useColors } from '@/theme/useColors';
import { sky } from '@/theme/weather';

const DAY = 24 * HOUR;
/** How long an absent forecast is still "on its way" before the screen says it is not coming. */
const PATIENCE_MS = 8000;
function useAppActive() {
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setActive(state === 'active'));
    return () => subscription.remove();
  }, []);
  return active;
}

export default function Vader() {
  const params = useLocalSearchParams<{ lat?: string; lon?: string; plats?: string; at?: string }>();
  const { coords, source } = useLocation();
  const { settings } = useSettings();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const active = useAppActive() && focused;
  const { height, fontScale } = useWindowDimensions();

  // A town looked up on the map, when the map was showing one.
  const lookedUp = useMemo<LatLng | null>(() => {
    const place = { latitude: Number(params.lat), longitude: Number(params.lon) };
    return params.lat && params.lon && isValidLatLng(place) ? place : null;
  }, [params.lat, params.lon]);
  const point = lookedUp ?? coords;
  const { latitude, longitude } = point;
  // The fallback position is nobody's weather. The header offers to choose a place.
  const placed = !!lookedUp || source !== 'default';
  const forecast = useWeather(settings.showWeather && placed, active, point, true);
  // The national file is two megabytes. Until it has had a fair chance to arrive, an empty
  // screen is a screen that is loading, and saying "inte tillgänglig" would be a lie that
  // corrects itself a second later. Returning to the app asks again, so the wait starts again.
  const [waited, setWaited] = useState(false);
  const missing = !forecast;
  useEffect(() => {
    if (!missing) return;
    const timer = setTimeout(() => setWaited(true), PATIENCE_MS);
    return () => {
      clearTimeout(timer);
      setWaited(false);
    };
  }, [missing, active]);

  const now = useSettingsClock(focused).getTime();
  const today = startOfZoneDay(now);
  const [chosen, setChosen] = useState<number | null>(() => {
    const at = Number(params.at);
    return Number.isFinite(at) && at > Date.now() ? at : null;
  });
  const [origin, setOrigin] = useState<number | null>(null);
  // A chosen instant the clock has caught up with is the present again.
  const selected = chosen !== null && chosen > now && forecast?.at(chosen) ? chosen : null;
  const at = selected ?? now;
  const stripOrigin = selected !== null && origin !== null && origin > now ? origin : null;

  const days = useMemo(
    () => [-1, 0, 1, 2].map(d => computePrayerTimes({ latitude, longitude }, zonePrayerDate(today, d), settings)),
    [latitude, longitude, today, settings],
  );
  const angles = useMemo(() => {
    const { fajrAngle, ishaAngle } = buildParams(settings, new Coordinates(latitude, longitude));
    return { fajrAngle: fajrAngle || undefined, ishaAngle: ishaAngle || undefined };
  }, [settings, latitude, longitude]);

  const slots = useMemo(() => prayerSlots(days, now, now + 2 * DAY), [days, now]);
  const next = slots.find(slot => slot.key !== 'sunrise') ?? null;
  // The walk shown is to the prayer the cursor is on, or the first one after it.
  const ahead_ = slots.find(slot => slot.key !== 'sunrise' && slot.at >= at) ?? null;

  function select(to: number | null) {
    if (to === null || to <= now) {
      setChosen(null);
      setOrigin(null);
      return;
    }
    setChosen(to);
    // The strip shows a day. Past its end it moves on, keeping the chosen hour in view.
    const start = stripOrigin ?? now;
    if (to > start + DAY || to < start) {
      const moved = Math.floor((to - 18 * HOUR) / HOUR) * HOUR;
      setOrigin(moved > now ? moved : null);
    }
  }

  // Choosing a prayer is a selection among discrete values, as it is on the map's dock:
  // one tick when it changes, none for pressing the row already chosen.
  function choose(to: number) {
    if (to !== selected) hapticSelection();
    select(to);
  }

  const weather = forecast?.at(at);
  const onPrayer = selected !== null ? slots.find(slot => slot.at === selected) : undefined;
  const dayStart = startOfZoneDay(at);
  const dayWord = dayStart === today ? '' : dayStart === addZoneDays(today, 1) ? 'i morgon' : weekday(dayStart);
  const clock = formatTime(new Date(at));
  const label = selected === null ? 'Just nu'
    : onPrayer ? [PRAYER_LABELS[onPrayer.key], dayWord, clock].filter(Boolean).join(' ')
    : dayWord ? dayWord[0]!.toUpperCase() + dayWord.slice(1) + ' ' + clock : clock;
  const feels = weather && feelsLike(weather);
  const sentence = forecast ? ahead(forecast, at) : undefined;

  const walkFrom = ahead_ ? Math.max(ahead_.at - HOUR / 2, Math.min(at, ahead_.at)) : 0;
  const journey = ahead_ && forecast?.journey(ahead_.at, walkFrom);
  const friday = !!ahead_ && ahead_.key === 'dhuhr' && zonePrayerDate(startOfZoneDay(ahead_.at)).getDay() === 5;

  const tomorrow = addZoneDays(today, 1);
  const dayAfter = addZoneDays(today, 2);
  const watch = useMemo(
    () => hilalWatch({ latitude, longitude }, today, settings.hijriOffset),
    [latitude, longitude, today, settings.hijriOffset],
  );
  const crescent = forecast ? hilalSky(forecast, watch, now) : undefined;
  // Said about the weather the reader is standing in, so only while the screen is on it.
  const dhikr = selected === null ? dhikrFor(weather) : undefined;

  // Friday's row says what the noon prayer will be like, while the hourly forecast reaches it.
  const fridayNoon = (start: number) => {
    const dhuhr = computePrayerTimes({ latitude, longitude }, zonePrayerDate(start), settings).dhuhr.getTime();
    const then = forecast?.at(dhuhr);
    return then ? formatTime(new Date(dhuhr)) + ' · ' + degrees(then) : undefined;
  };

  // The forecast stays mounted while reading the outlook. Track the measured
  // edge (including the place header and scaled text), not every scroll in state.
  const sceneBounds = useRef({ contentTop: 0, bottom: Infinity, scroll: 0, visible: true });
  const [sceneVisible, setSceneVisible] = useState(true);
  function updateScene(bounds: { contentTop?: number; bottom?: number; scroll?: number }) {
    const current = Object.assign(sceneBounds.current, bounds);
    const visible = current.scroll < current.contentTop + current.bottom;
    if (visible !== current.visible) {
      current.visible = visible;
      setSceneVisible(visible);
    }
  }

  const sceneHeight = Math.round(Math.min(320, Math.max(220, height * 0.32)));

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: c.paper }]} edges={['top']}>
      <InstrumentSheet
        title="Väder"
        place={lookedUp ? params.plats || undefined : undefined}
        scrollEventThrottle={100}
        onScroll={event => updateScene({ scroll: event.nativeEvent.contentOffset.y })}
        contentContainerStyle={{ paddingBottom: insets.bottom + space.xxxl }}
      >
        <View style={styles.content} onLayout={event => updateScene({ contentTop: event.nativeEvent.layout.y })}>
          {forecast && weather ? <>
            <View onLayout={({ nativeEvent: { layout } }) => updateScene({ bottom: layout.y + layout.height })}
              style={[styles.scene, { minHeight: sceneHeight, backgroundColor: sky.shore }]}>
              <WeatherScene point={point} at={at} forecast={forecast} animate={active && sceneVisible} {...angles} />
              <View style={styles.reading} accessible accessibilityLiveRegion="polite" accessibilityLabel={[
                label, describe(weather), feels !== undefined && 'känns som ' + signed(feels), sentence,
              ].filter(Boolean).join(', ')}>
                <Text style={[type.footnote, styles.light]}>{label}</Text>
                <Text maxFontSizeMultiplier={1.4} style={[styles.temperature, mono, styles.light]}>{degrees(weather)}</Text>
                <Text style={[type.subhead, styles.light]}>{weather.condition}</Text>
                {feels !== undefined && <Text style={[type.footnote, styles.light]}>Känns som {signed(feels)}</Text>}
                {sentence && <Text style={[type.footnote, styles.light, styles.sentence]}>{sentence}</Text>}
              </View>
              {selected !== null && (
                <Pressable accessibilityRole="button" accessibilityLabel="Nu" accessibilityHint="Visar vädret just nu"
                  hitSlop={8} onPress={() => { hapticSelection(); select(null); }}
                  style={({ pressed }) => [styles.now, { top: space.md, minHeight: 32 * Math.min(fontScale, 1.4) }, pressed && { opacity: 0.7 }]}>
                  <Text maxFontSizeMultiplier={1.4} style={[type.label, { color: sky.light }]}>Nu</Text>
                </Pressable>
              )}
            </View>
            <Readings weather={weather} />
            {dhikr && <WeatherDua key={dhikr.key} dhikr={dhikr} />}
            {ahead_ && journey && (
              <WalkCard prayer={ahead_} from={walkFrom} weather={journey} jumuah={friday}
                verdict={walk(forecast, ahead_.at, walkFrom)} />
            )}
            <DayStrip key={latitude + ',' + longitude} forecast={forecast} point={point} now={now} origin={stripOrigin}
              selected={selected} onSelect={select} days={days} next={next} {...angles} />
            {crescent && watch && <HilalSkyRow watch={watch} sky={crescent} now={now} />}
            <PrayerForecast forecast={forecast} days={days} from={now} until={tomorrow - 1} heading="I dag"
              range={range(forecast, now, tomorrow - 1)} next={next} selected={selected} onSelect={choose} />
            <PrayerForecast forecast={forecast} days={days} from={tomorrow} until={dayAfter - 1} heading="I morgon"
              next={next} selected={selected} onSelect={choose} />
            <Outlook days={forecast.days.filter(day => day.start > today).slice(0, 7)} hijriOffset={settings.hijriOffset} jumuah={fridayNoon} />
            <Source created={forecast.created} />
          </> : !placed || !settings.showWeather || waited ? (
            <Text style={[type.body, styles.missing, { color: c.inkMuted }]}>
              {!placed ? 'Välj en ort för att se prognosen.'
                : !settings.showWeather ? 'Väder är avstängt i inställningarna.'
                : 'Prognosen är inte tillgänglig just nu.'}
            </Text>
          ) : (
            // The scene's own ground, at the scene's own size: what arrives lands in place.
            <View style={[styles.scene, { minHeight: sceneHeight, backgroundColor: c.surface }]}
              accessible accessibilityLabel="Hämtar prognosen" />
          )}
        </View>
      </InstrumentSheet>
    </SafeAreaView>
  );
}

function Source({ created }: { created: number }) {
  const c = useColors();
  const [open, setOpen] = useState(false);
  const made = formatShortDate(new Date(created)) + ' ' + formatTime(new Date(created));
  return (
    <View>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)}
        accessibilityLabel={'Prognos från SMHI, ' + made} accessibilityHint="Visar hur prognosen är gjord"
        style={({ pressed }) => [styles.source, pressed && { opacity: 0.6 }]}>
        <Text style={[type.caption, mono, { color: c.inkMuted, flexShrink: 1 }]}>
          SMHI · {made} · CC BY 4.0
        </Text>
      </Pressable>
      {open && <Text style={[type.caption, styles.method, { color: c.inkMuted }]}>
        Prognosen gäller en ruta på ungefär en mil och är avrundad. Mellan prognosens klockslag är temperaturen
        uppskattad. Inför bönen ser du temperaturen när du kommer fram och den kraftigaste nederbörden och vinden
        på vägen. Himlen i bilden är beräknad från solens och månens läge; molnen följer prognosen.
      </Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { paddingHorizontal: space.lg, paddingTop: space.lg, gap: space.md },
  scene: { borderRadius: radius.xl, overflow: 'hidden', justifyContent: 'flex-end' },
  reading: { padding: space.xl, maxWidth: '78%' },
  light: { color: sky.light, textShadowColor: hexToRgba(sky.night, 0.45), textShadowRadius: 6 },
  // The screen's one display numeral.
  temperature: { fontSize: 72, fontWeight: '300', letterSpacing: -3, lineHeight: 80 },
  sentence: { marginTop: space.xs },
  now: {
    position: 'absolute', right: space.md, minWidth: touchTarget, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: space.md, borderRadius: radius.round, backgroundColor: hexToRgba(sky.night, 0.38),
    borderWidth: StyleSheet.hairlineWidth, borderColor: hexToRgba(sky.light, 0.35),
  },
  source: { alignItems: 'center', justifyContent: 'center', minHeight: touchTarget },
  method: { textAlign: 'center', paddingHorizontal: space.lg },
  missing: { paddingTop: space.xl },
});

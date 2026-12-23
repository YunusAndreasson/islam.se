// Turns a day of prayer times into a WidgetKit timeline. The iOS widget is NOT a
// live JS process — instead the app hands WidgetKit a list of dated entries and the
// system renders each at its scheduled instant, advancing the "next prayer" with no
// background execution. Entries start at each prayer, ten minutes later when »Dags för« gives
// way to the next one, at midnight and at each solar phase change.
import type { PrayerTimes } from 'adhan';
import type { WidgetTimelineEntry } from 'expo-widgets';
import type { LatLng } from '@/lib/prayer-times';
import { computePrayerTimes, PRAYER_ORDER } from '@/lib/prayer-times';
import type { PrayerSettings } from '@/lib/settings/types';
import { sunAltitudeDeg } from '@/lib/solar/sun';
import { addZoneDays, startOfZoneDay, zonePrayerDate } from '@/lib/zone-time';
import { arrivalEnd, buildPayloadAt, sampleWidgetAt, type WidgetPayload, widgetSolarDay } from './payload';

export type PrayerTimelineEntry = WidgetTimelineEntry<WidgetPayload>;

/** How many days of boundaries to emit. The provider's reload policy is `.atEnd`
 *  (expo-widgets' WidgetsTimelineProvider), so once the LAST entry's date passes,
 *  WidgetKit asks for a new timeline — and gets the same stored one back, because
 *  only the app can produce a fresh one and the app may not have been opened. At the
 *  old 36 h that left the widget frozen on a stale "next prayer" after a day and a
 *  half away, while `.atEnd` re-requested against the (budgeted) background reload
 *  allowance. Seven days cover a full week away from the app; additional sky
 *  transitions fit within the shared storage budget. A terminal placeholder
 *  clears the schedule at the horizon, even if the app/background task never runs.
 *  The next foreground re-pushes from `now`. */
const SPAN_DAYS = 7;
const SPAN_MS = SPAN_DAYS * 24 * 60 * 60 * 1000;
/** Every prayer, arrival and midnight, the final-minute entries and the sky's phases, with
 *  room left to move the sun. timeline.test.ts holds the total under 256 KB. */
const MAX_ENTRIES = 200;
const MINUTE = 60_000;

/** Fill the spaces between essential events. Prioritize the next 24 hours,
 * then give later days the coarser positions first. No additional reloads. */
function addSolarPositions(boundaries: Set<number>, coords: LatLng, now: number, end: number) {
  const anchors = [...boundaries, end];
  const room = (at: number, minutes: number) =>
    !anchors.some(t => Math.abs(at - t) < minutes * MINUTE);
  function insert(at: number) {
    boundaries.add(at);
    anchors.push(at);
  }
  // Start with an hourly pass, then half-hours and the low sun at quarter
  // hours. Skip the night dot and use nearby prayers as free position updates.
  const tomorrow = now + 24 * 60 * MINUTE;
  for (const [start, stop, step] of [
    [now, tomorrow, 60], [now, tomorrow, 30], [now, tomorrow, 15],
    [tomorrow, end, 120], [tomorrow, end, 60], [tomorrow, end, 30],
  ] as const) {
    const interval = step * MINUTE;
    for (let at = Math.ceil(start / interval) * interval; at < stop; at += interval) {
      if (boundaries.size >= MAX_ENTRIES - 1) return;
      if (!room(at, step * 0.6)) continue;
      const altitude = sunAltitudeDeg(coords.latitude, coords.longitude, new Date(at));
      if (altitude < -12 || (step === 15 && Math.abs(altitude) > 6)) continue;
      insert(at);
    }
  }
}

/**
 * Build the timeline of {@link PrayerTimelineEntry} for `coords`/`settings`, starting
 * at `now`. `location` is the resolved label shared by every entry. Deterministic for
 * a fixed (coords, settings, location, now) — the prayer maths and Europe/Stockholm
 * formatting carry no hidden clock — so it unit-tests cleanly.
 */
export function buildTimeline(
  coords: LatLng,
  settings: PrayerSettings,
  location: string,
  now: number = Date.now(),
  widgetKit = true,
): PrayerTimelineEntry[] {
  // Memoise prayer-times by Stockholm calendar day (the prayerDate's local y/m/d).
  // The boundary scan below includes adjacent days, and buildPayloadAt re-derives its
  // own day (+ tomorrow on rollover) for each entry — without this the
  // same day's adhan computation ran once PER ENTRY. Shared across the scan and every
  // entry, so the whole build does one computation per calendar day it touches.
  const byDay = new Map<string, PrayerTimes>();
  const resolveDay = (prayerDate: Date): PrayerTimes => {
    const key = `${prayerDate.getFullYear()}-${prayerDate.getMonth()}-${prayerDate.getDate()}`;
    let times = byDay.get(key);
    if (!times) {
      times = computePrayerTimes(coords, prayerDate, settings);
      byDay.set(key, times);
    }
    return times;
  };

  // Keep solar samples shared for all the day's entries.
  const solarDays = new Map<number, ReturnType<typeof widgetSolarDay>>();
  const resolveSolar = (startMs: number) => {
    let solar = solarDays.get(startMs);
    if (!solar) {
      solar = widgetSolarDay(coords, startMs);
      solarDays.set(startMs, solar);
    }
    return solar;
  };

  const boundaries = new Set<number>([now]);
  const skyUpdates = new Set<number>();
  const seconds = new Set<number>();
  const settles = new Set<number>();
  const horizon = now + SPAN_MS;

  // Include both adjacent prayer days. A late Isha can cross into the first
  // civil day, and an adjusted Fajr can fall before the last midnight. A DST
  // transition can also change the number of civil days in our fixed span.
  const lastDay = zonePrayerDate(horizon - 1, 1);
  for (let date = zonePrayerDate(now, -1); date <= lastDay;
    date = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, 12)) {
    const times = resolveDay(date);
    for (const key of PRAYER_ORDER) {
      const t = times[key].getTime();
      if (!Number.isFinite(t)) continue; // skip polar-unresolved slots
      if (t > now && t < horizon) boundaries.add(t);
      // Also for a prayer that began just before `now`: its »Dags för« is still on screen.
      const settled = key === 'sunrise' ? null : arrivalEnd(t, resolveDay);
      if (settled != null && settled > now && settled < horizon) settles.add(settled);
      // A single extra entry switches the native timer to seconds. Android
      // controls the format in its provider, independently of this timeline.
      const lastMinute = t - MINUTE;
      if (widgetKit && lastMinute > now && lastMinute < horizon) seconds.add(lastMinute);
    }
  }

  // Midnight matters as much as any prayer: between 00:00 and Fajr the only entry
  // WidgetKit had was the one built just after YESTERDAY's Isha, so the medium
  // widget's schedule column, its Gregorian/Hijri footer and the "I MORGON" eyebrow
  // all kept showing the previous day for those three-odd hours. A Stockholm-midnight
  // boundary rebuilds the payload on the new civil day. addZoneDays is the
  // noon-anchored step — a naive +24 h lands at 23:00 on the 25-hour autumn day.
  let dayStart = startOfZoneDay(now);
  while (dayStart < horizon) {
    if (dayStart > now) boundaries.add(dayStart);
    const nextStart = addZoneDays(dayStart, 1);
    if (widgetKit) {
      // Bracket crossings with the daily samples, then refine to within a minute.
      // Linear interpolation alone can land on the wrong side of a long twilight.
      const { altitudes } = resolveSolar(dayStart);
      const step = (nextStart - dayStart) / (altitudes.length - 1);
      for (let i = 1; i < altitudes.length; i++) {
        const a = altitudes[i - 1]!, b = altitudes[i]!;
        for (const threshold of [-12, -2, 4]) {
          if ((a < threshold) === (b < threshold)) continue;
          let lo = dayStart + step * (i - 1);
          let hi = lo + step;
          while (hi - lo > 60_000) {
            const mid = Math.floor((hi + lo) / 2);
            const altitude = sunAltitudeDeg(coords.latitude, coords.longitude, new Date(mid));
            if ((altitude < threshold) === (a < threshold)) lo = mid;
            else hi = mid;
          }
          const at = Math.ceil(hi);
          if (at > now && at < horizon) skyUpdates.add(at);
        }
      }
    }
    dayStart = nextStart;
  }

  // Reserve every schedule boundary and expiry before spending slots on artwork.
  for (const at of settles) if (boundaries.has(at)) settles.delete(at); else boundaries.add(at);
  const required = new Set(boundaries);
  // Two prayers a minute apart (Kiruna in June) need no second entry in between.
  for (const at of seconds) if (![...required].some(t => Math.abs(at - t) < MINUTE / 2)) boundaries.add(at);
  for (const at of skyUpdates) {
    if (boundaries.size >= MAX_ENTRIES - 1) break;
    // A nearby later prayer already has the new sky. An earlier one still
    // has the old sky, so defer the change a few minutes instead of losing it.
    const spacing = 5 * MINUTE;
    let change = at;
    for (const t of boundaries) {
      if (t <= at && t + spacing > change) change = t + spacing;
    }
    if (horizon - change >= spacing && ![...boundaries].some(t => t >= at && t < change + spacing)) {
      boundaries.add(change);
    }
  }
  const beforePositions = new Set(boundaries);
  if (widgetKit) addSolarPositions(boundaries, coords, now, horizon);
  let base: WidgetPayload | undefined;
  let day: ReturnType<typeof widgetSolarDay> | undefined;
  const entries = [...boundaries]
    .sort((a, b) => a - b)
    .slice(0, MAX_ENTRIES - 1)
    .map((at) => {
      if (widgetKit && base && day && !required.has(at) && at < day.endMs) {
        const props = sampleWidgetAt(base, coords, at, day);
        props.sample = seconds.has(at) ? 'seconds' : beforePositions.has(at) ? 'sky' : 'position';
        return { date: new Date(at), props };
      }
      const props = buildPayloadAt(coords, settings, at, location, resolveDay, resolveSolar);
      if (settles.has(at)) props.settles = true;
      if (widgetKit && props.solar) {
        base = props;
        day = resolveSolar(startOfZoneDay(at));
        const { altitude, rising, hourAngle, progress } = props.solar;
        props.solar = { altitude, rising, hourAngle, progress };
      }
      return { date: new Date(at), props };
    });
  // WidgetKit keeps the final stored entry indefinitely. Do not leave an expired
  // prayer/countdown there: every family already supports an empty-payload state.
  entries.push({
    date: new Date(horizon),
    props: {
      location, theme: settings.theme, hijri: '', rows: [], status: 'expired',
      nextArabic: '', nextTime: '–', nextAtMs: null, nextIsTomorrow: false,
    },
  });
  return entries;
}

export { SPAN_DAYS, SPAN_MS, MAX_ENTRIES };

// The data model the home-screen widget renders, and the pure builder that produces
// it for a given instant. This is deliberately framework-free (no React, no native
// modules): it reuses the SAME prayer-time, Hijri and formatting libraries the app
// screens use, so the widget can never show a different schedule than the app. The
// iOS widget UI (src/widgets/PrayerTimesWidget.tsx) consumes a WidgetPayload as its
// props; the timeline builder (./timeline.ts) calls buildPayloadAt once per segment.
import { ARRIVAL_LABEL } from '@/lib/alert-copy';
import { formatHijri, toHijri } from '@/lib/hijri';
import { RAMADAN } from '@/lib/moon/month';
import { activeFajrEnd, prayerDayLabel } from '@/lib/prayer-summary';
import { skyAt } from './sky';
import {
  computePrayerTimes,
  formatTime,
  type LatLng,
  type NextPrayer,
  PRAYER_LABELS,
  PRAYER_ORDER,
  type PrayerKey,
  PRAYER_SWEDISH_NAMES,
  selectNextPrayer,
} from '@/lib/prayer-times';
import type { PrayerTimes } from 'adhan';
import type { PrayerSettings, ThemePreference } from '@/lib/settings/types';
import { sunAltitudeDeg, sunPositionDeg } from '@/lib/solar/sun';
import { addZoneDays, getDisplayZone, startOfZoneDay, zonePrayerDate } from '@/lib/zone-time';

/** Resolve the prayer times for a given Stockholm prayer-date. A timeline build passes
 *  a per-day-memoised resolver so the same calendar day isn't recomputed for each of
 *  its ~16 entries; standalone callers omit it and compute directly. */
export type DayResolver = (prayerDate: Date) => PrayerTimes;

/** One row in the widget's day schedule. `sunrise` is a marker (end of Fajr's
 *  window), not a prayer — flagged so the UI can render it quietly. */
interface WidgetPrayerRow {
  key: PrayerKey;
  /** Transliterated prayer/time-marker name, e.g. "Ẓuhr". */
  arabic: string;
  /** 24-hour clock time in the app's display zone (lib/zone-time — the device's own,
   *  Stockholm by default), or "—" if unresolved (polar night/day). */
  time: string;
  /** True for sunrise (Shurūq) — a time marker, not an obligatory prayer. */
  isMarker: boolean;
  /** True for the next obligatory prayer, when this schedule holds it. */
  isNext: boolean;
  /** The prayer whose time it is now, when this schedule holds it. */
  isCurrent?: boolean;
}

/**
 * What every surface leads with, decided once here. The Home Screen, the Lock Screen, Android
 * and the previews in the app each used to work it out for themselves, and disagreed: from
 * Fajr to sunrise one said »Fajr slutar 08:37« and the others »Ẓuhr 11:52«.
 */
export interface WidgetHero {
  kind: 'next' | 'fajrEnd' | 'arrived';
  /** The small line above: »Dags för«, the day when it is not today, and in Ramaḍān what the
   *  time means for the fast. Absent when there is nothing to add. */
  label?: string;
  /** »i morgon«, for the surfaces that have only one line. Absent today. */
  day?: string;
  /** »Maghrib« or »Fajr slutar«. */
  title: string;
  time: string;
  /** What the countdown runs to. Absent when the prayer has just begun. */
  atMs?: number;
  /** What follows, as a finished line: the word order differs (»Därefter ʿAṣr 12:47«, but
   *  »Slutar 08:37« under Fajr), so no surface puts it together from parts. */
  then?: string;
}

export interface WidgetSolarDay {
  startMs: number;
  endMs: number;
  /** Solar altitude in degrees at equally spaced instants, including both endpoints. */
  altitudes: number[];
}

export function widgetSolarDay(coords: LatLng, startMs: number): WidgetSolarDay {
  const endMs = addZoneDays(startMs, 1);
  return {
    startMs,
    endMs,
    altitudes: Array.from({ length: 25 }, (_, hour) => sunAltitudeDeg(
      coords.latitude, coords.longitude, new Date(startMs + (endMs - startMs) * hour / 24),
    )),
  };
}

/** Everything the widget needs to render a single timeline entry. Plain JSON so it
 *  can cross the bridge to the native WidgetKit extension unchanged. */
export interface WidgetPayload {
  timeZone?: string;
  /** Absent when no time could be resolved, and in schedules stored by 1.3.34 and earlier. */
  hero?: WidgetHero;
  /** City / tätort label, e.g. "Göteborg". */
  location: string;
  /** "9 Dhū al-ḥijja 1447". */
  hijri: string;
  /** The six slots of the schedule the hero belongs to: tomorrow's once ʿIshāʾ is over. */
  rows: WidgetPrayerRow[];
  /** »Maghrib efter midnatt«: a row that falls on another civil day than its schedule. */
  note?: string;
  /** Every Maghrib on today's civil date. Far north there can be none, or two. */
  maghribToday?: string[];
  /** The next obligatory prayer's transliterated name ("" when none could be resolved). */
  nextArabic: string;
  /** Its clock time, or "—". */
  nextTime: string;
  /** Its epoch ms, for the widget's live relative countdown (null if unresolved). */
  nextAtMs: number | null;
  showSeconds?: boolean;
  /** Optional timeline samples. Never set on a prayer, midnight, initial or expiry entry. */
  sample?: 'seconds' | 'sky' | 'position';
  /** This entry only ends »Dags för«. No reason to wake a sleeping phone for it. */
  settles?: true;
  /** True when the event occurs on tomorrow's civil date in the display zone. */
  nextIsTomorrow: boolean;
  nextKey?: PrayerKey;
  previousAtMs?: number;
  sky?: ReturnType<typeof skyAt>;
  /** Tomorrow's Fajr, unless the hero already names it or it could not be resolved. */
  tomorrowFajr?: string;
  // WidgetKit needs a single position. Android also interpolates the daily
  // samples between prayer boundaries when its host asks for a redraw.
  solar?: Partial<WidgetSolarDay> & { progress: number; altitude: number; rising: boolean; hourAngle: number };
  /** `zone` is set by the providers themselves, when the phone has left the schedule's time zone. */
  status?: 'expired' | 'zone';
  /** The user's appearance preference; the widget resolves 'system' against the
   *  WidgetKit colour scheme, and honours an explicit 'light'/'dark' lock. */
  theme: ThemePreference;
}

function solarSample(coords: LatLng, atMs: number, day: WidgetSolarDay) {
  const { altDeg: altitude, haDeg: hourAngle } = sunPositionDeg(coords.latitude, coords.longitude, new Date(atMs));
  const rising = sunAltitudeDeg(coords.latitude, coords.longitude, new Date(atMs + 60_000)) > altitude;

  // A tenth of a point on screen at most. Every digit is stored two hundred times over.
  const round = (value: number, digits: number) => Number(value.toFixed(digits));
  return { hourAngle: round(hourAngle, 2), progress: round((atMs - day.startMs) / (day.endMs - day.startMs), 5),
    altitude: round(altitude, 3), rising };
}

// Between required entries all prayer rows, labels and dates are identical.
// Only the artwork and the native timer precision can change.
export function sampleWidgetAt(base: WidgetPayload, coords: LatLng, atMs: number, day: WidgetSolarDay): WidgetPayload {
  const solar = solarSample(coords, atMs, day);
  const { settles: _, ...rest } = base;
  return {
    ...rest,
    sky: skyAt(solar.altitude, solar.rising),
    solar,
    ...(showSeconds(base.hero?.atMs, atMs) ? { showSeconds: true } : {}),
  };
}

function showSeconds(target: number | undefined, now: number) {
  return target != null && target - now <= 60_000;
}

/** How long a prayer that has just begun keeps the headline. */
export const ARRIVAL_MS = 10 * 60_000;

/** A slot that has begun, and which schedule it belongs to: -1 yesterday's, 0 today's, 1 tomorrow's. */
interface Begun { key: PrayerKey; at: number; offset: number }
const offsetOf = (event: NextPrayer) => (event.nextDay ? 1 : event.previousDay ? -1 : 0);

function prayerWindow(atMs: number, compute: DayResolver) {
  // Civil days in the display zone, as local Dates carrying their Y/M/D: formatHijri and
  // toHijri read local date FIELDS, so passing the raw instant would read the DEVICE's
  // calendar day instead, and the Hijri line could be a day off around midnight.
  // Adjacent prayer dates can overlap today after high-latitude rules and adjustments.
  const days = [compute(zonePrayerDate(atMs, -1)), compute(zonePrayerDate(atMs)), compute(zonePrayerDate(atMs, 1))] as
    [PrayerTimes, PrayerTimes, PrayerTimes];
  const [previousTimes, times, tomorrowTimes] = days;
  const fajrEnd = activeFajrEnd(atMs, days);
  // At its starting instant a prayer becomes current. The app's general
  // next-prayer query is inclusive, so advance its instant by one millisecond here.
  const next = selectNextPrayer(times, tomorrowTimes, atMs + 1, previousTimes);
  // Whichever comes first. In Kiruna's June, with adjusted times, a Maghrib can fall before
  // the end of the Fajr it overlaps.
  const upcoming = fajrEnd && (!next || fajrEnd.at < next.at) ? fajrEnd : next;

  let current: Begun | undefined;
  for (const [index, day] of days.entries()) {
    for (const key of PRAYER_ORDER) {
      const at = day[key].getTime();
      if (at <= atMs && (!current || at > current.at)) current = { key, at, offset: index - 1 };
    }
  }
  // Two prayers minutes apart leave no room for it: the one still to come matters more.
  const arrived = current && current.key !== 'sunrise' && atMs - current.at < ARRIVAL_MS &&
    (!upcoming || upcoming.at - current.at >= 2 * ARRIVAL_MS) ? current : null;
  return { days, next, upcoming, current, arrived };
}

/** When the prayer that begins at `at` gives up the headline, or null if it never has it. */
export function arrivalEnd(at: number, compute: DayResolver): number | null {
  return prayerWindow(at, compute).arrived?.at === at ? at + ARRIVAL_MS : null;
}

function heroAt(atMs: number, window: ReturnType<typeof prayerWindow>, compute: DayResolver, hijriOffset: number): WidgetHero | undefined {
  const { arrived, upcoming } = window;
  const shown = arrived ?? upcoming;
  if (!shown) return undefined;
  const following = arrived ? upcoming : prayerWindow(shown.at, compute).upcoming;
  const ends = following?.key === 'sunrise';
  // With no other time to be had, the same prayer a day later says nothing new.
  const then = following && following.key !== shown.key && (ends && shown.key === 'fajr' ? 'Slutar ' : ends ? 'Därefter slutar Fajr '
    : `Därefter ${PRAYER_LABELS[following.key]} `) + formatTime(new Date(following.at));
  const hero = { title: PRAYER_LABELS[shown.key], time: formatTime(new Date(shown.at)), ...(then ? { then } : {}) };
  if (arrived) return { kind: 'arrived', label: ARRIVAL_LABEL, ...hero };

  const event = upcoming!;
  const day = prayerDayLabel(event.at, startOfZoneDay(atMs));
  // The fast belongs to the prayer's own schedule: the evening before Ramaḍān already
  // counts down to its first Fajr, and the evening after its last Maghrib does not.
  const fasting = toHijri(zonePrayerDate(atMs, offsetOf(event)), hijriOffset).month === RAMADAN;
  const fast = !fasting ? null : event.key === 'maghrib' ? 'Fastan bryts' : event.key === 'fajr' ? 'Fastan börjar' : null;
  const label = [day && day[0]!.toUpperCase() + day.slice(1), fast].filter(Boolean).join(' · ');
  return {
    kind: event.key === 'sunrise' ? 'fajrEnd' : 'next',
    ...(label ? { label } : {}),
    ...(day ? { day } : {}),
    ...hero,
    ...(event.key === 'sunrise' ? { title: 'Fajr slutar' } : {}),
    atMs: event.at,
  };
}

/** »Maghrib och ʿIshāʾ efter midnatt«: hh:mm alone cannot say that a row is not on the day
 *  its schedule is for. Far north in summer that is most evenings. */
function dayNote(times: PrayerTimes, startMs: number, endMs: number): string | undefined {
  const where = (test: (at: number) => boolean) => PRAYER_ORDER
    .filter(key => key !== 'sunrise' && test(times[key].getTime())).map(key => PRAYER_LABELS[key]);
  const names = (list: string[]) => list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} och ${list.at(-1)}`;
  const before = where(at => at < startMs), after = where(at => at >= endMs);
  return [before.length && `${names(before)} före midnatt`, after.length && `${names(after)} efter midnatt`]
    .filter(Boolean).join(' · ') || undefined;
}

/**
 * Build the widget payload as of the instant `atMs`, for `coords`/`settings`.
 * The next prayer is the first slot strictly after `atMs`, including occurrences
 * across adjacent prayer dates. The timeline shares one location label.
 */
export function buildPayloadAt(
  coords: LatLng,
  settings: PrayerSettings,
  atMs: number,
  location: string,
  resolveDay?: DayResolver,
  resolveSolar?: (startMs: number) => WidgetSolarDay,
): WidgetPayload {
  // Default resolver computes directly; buildTimeline passes a per-day-cached one so a
  // timeline's many entries on the same calendar day share a single adhan computation.
  const compute = resolveDay ?? ((d: Date) => computePrayerTimes(coords, d, settings));
  const window = prayerWindow(atMs, compute);
  const { days, next, upcoming, current, arrived } = window;
  const hero = heroAt(atMs, window, compute, settings.hijriOffset);

  const dayStart = startOfZoneDay(atMs);
  const solarDay = resolveSolar?.(dayStart) ?? widgetSolarDay(coords, dayStart);
  const solar = solarSample(coords, atMs, solarDay);
  const tomorrowStart = solarDay.endMs;
  const nextIsTomorrow = next != null && startOfZoneDay(next.at) === tomorrowStart;

  // The widget footer promises a civil date. In the far north the next
  // schedule's Fajr can be tonight, so check the following schedule too.
  const tomorrowTimes = days[2];
  const dawn = tomorrowTimes.fajr.getTime() < tomorrowStart
    ? compute(zonePrayerDate(atMs, 2)).fajr : tomorrowTimes.fajr;
  const showDawn = startOfZoneDay(dawn.getTime()) === tomorrowStart && dawn.getTime() !== next?.at;

  // The table is the schedule the headline belongs to, so the prayer it names is always one of
  // the rows. That is tomorrow's from the end of ʿIshāʾ, and yesterday's while a Maghrib or
  // ʿIshāʾ from before midnight is still ahead.
  const offset = arrived ? arrived.offset : upcoming ? offsetOf(upcoming) : 0;
  const times = days[offset + 1]!;
  const rows: WidgetPrayerRow[] = PRAYER_ORDER.map((key, index) => {
    const following = PRAYER_ORDER[index + 1];
    return {
      key,
      arabic: PRAYER_LABELS[key],
      time: formatTime(times[key]),
      isMarker: key === 'sunrise',
      isNext: next != null && offsetOf(next) === offset && key === next.key,
      // Without a time for the slot after it nobody can say that the prayer's time is still on.
      isCurrent: key !== 'sunrise' && current?.offset === offset && key === current.key &&
        (!following || Number.isFinite(times[following].getTime())),
    };
  });
  const note = dayNote(times, addZoneDays(dayStart, offset), addZoneDays(dayStart, offset + 1));

  return {
    location,
    timeZone: getDisplayZone(),
    ...(hero ? { hero } : {}),
    hijri: formatHijri(zonePrayerDate(atMs), settings.hijriOffset),
    rows,
    ...(note ? { note } : {}),
    maghribToday: days.map(day => day.maghrib).filter(at => at.getTime() >= dayStart && at.getTime() < tomorrowStart).map(formatTime),
    ...(next ? { nextKey: next.key } : {}),
    ...(current ? { previousAtMs: current.at } : {}),
    sky: skyAt(solar.altitude, solar.rising),
    nextArabic: next ? PRAYER_LABELS[next.key] : '',
    nextTime: next ? formatTime(new Date(next.at)) : '–',
    nextAtMs: next?.at ?? null,
    ...(showSeconds(hero?.atMs, atMs) ? { showSeconds: true } : {}),
    nextIsTomorrow,
    ...(showDawn ? { tomorrowFajr: formatTime(dawn) } : {}),
    solar: { ...solarDay, ...solar },
    theme: settings.theme,
  };
}

// The countdown needs just one event. Avoid constructing a widget schedule,
// Hijri date and a full day of solar samples for each activity reconciliation.
export type ActivityTarget = Pick<WidgetPayload, 'nextKey' | 'nextArabic' | 'nextTime' | 'nextAtMs'> & { nextSwedish: string };

export function activityTargetAt(coords: LatLng, settings: PrayerSettings, atMs: number, includeFajrEnd = false): ActivityTarget {
  const window = prayerWindow(atMs, d => computePrayerTimes(coords, d, settings));
  const next = includeFajrEnd ? window.upcoming : window.next;
  return {
    nextKey: next?.key,
    nextArabic: next ? PRAYER_LABELS[next.key] : '',
    nextSwedish: next ? PRAYER_SWEDISH_NAMES[next.key] : '',
    nextTime: next ? formatTime(new Date(next.at)) : '–',
    nextAtMs: next?.at ?? null,
  };
}

/** The Live Activity always includes the end of Fajr. Android's notification follows the
 *  reader's own choice to be reminded of it (./android-ongoing). */
export function liveActivityPayloadAt(coords: LatLng, settings: PrayerSettings, now: number) {
  return activityTargetAt(coords, settings, now, true);
}

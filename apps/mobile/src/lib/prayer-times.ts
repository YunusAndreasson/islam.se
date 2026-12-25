// Bridges PrayerSettings (our serialisable shape) onto adhan's CalculationParameters
// and computes the day's prayer times. Kept UI-free so any screen can call it.
import {
  type CalculationParameters,
  CalculationMethod,
  Coordinates,
  HighLatitudeRule,
  Madhab,
  PolarCircleResolution,
  PrayerTimes,
  Rounding,
  Shafaq,
} from 'adhan';

import {
  type CalculationMethodKey,
  type HighLatitudeRuleKey,
  type PolarCircleResolutionKey,
  type PrayerSettings,
  PRAYER_SLOT_KEYS,
  type PrayerSlotKey,
} from './settings/types';
import { isValidLatLng } from './coordinates';
import { solarParams } from './solar/sun';
import { getDisplayZone } from './zone-time';

export type LatLng = Pick<Coordinates, 'latitude' | 'longitude'>;

/** Each preset key → its adhan factory. Drives both compute and the settings UI. */
const METHOD_FACTORY: Record<CalculationMethodKey, () => CalculationParameters> = {
  MuslimWorldLeague: CalculationMethod.MuslimWorldLeague,
  Egyptian: CalculationMethod.Egyptian,
  Karachi: CalculationMethod.Karachi,
  UmmAlQura: CalculationMethod.UmmAlQura,
  Dubai: CalculationMethod.Dubai,
  Qatar: CalculationMethod.Qatar,
  Kuwait: CalculationMethod.Kuwait,
  MoonsightingCommittee: CalculationMethod.MoonsightingCommittee,
  Singapore: CalculationMethod.Singapore,
  Turkey: CalculationMethod.Turkey,
  Tehran: CalculationMethod.Tehran,
  NorthAmerica: CalculationMethod.NorthAmerica,
  Other: CalculationMethod.Other,
};

const HIGH_LAT_RULE: Record<
  Exclude<HighLatitudeRuleKey, 'auto'>,
  (typeof HighLatitudeRule)[keyof typeof HighLatitudeRule]
> = {
  middleOfTheNight: HighLatitudeRule.MiddleOfTheNight,
  seventhOfTheNight: HighLatitudeRule.SeventhOfTheNight,
  twilightAngle: HighLatitudeRule.TwilightAngle,
};

const POLAR_RESOLUTION: Record<
  PolarCircleResolutionKey,
  (typeof PolarCircleResolution)[keyof typeof PolarCircleResolution]
> = {
  aqrabBalad: PolarCircleResolution.AqrabBalad,
  aqrabYaum: PolarCircleResolution.AqrabYaum,
  unresolved: PolarCircleResolution.Unresolved,
};

const ROUNDING = {
  nearest: Rounding.Nearest,
  up: Rounding.Up,
  none: Rounding.None,
} as const;

const SHAFAQ = {
  general: Shafaq.General,
  ahmer: Shafaq.Ahmer,
  abyad: Shafaq.Abyad,
} as const;

/** Translate settings into a configured adhan CalculationParameters for `coords`. */
export function buildParams(settings: PrayerSettings, coords: Coordinates): CalculationParameters {
  const params = METHOD_FACTORY[settings.calculationMethod]();
  params.madhab = settings.madhab === 'hanafi' ? Madhab.Hanafi : Madhab.Shafi;
  // 'auto' defers to adhan's latitude-aware recommendation; otherwise honour the
  // explicit choice. recommended() needs the coordinate, hence resolved here.
  params.highLatitudeRule =
    settings.highLatitudeRule === 'auto'
      ? HighLatitudeRule.recommended(coords)
      : HIGH_LAT_RULE[settings.highLatitudeRule];
  params.polarCircleResolution = POLAR_RESOLUTION[settings.polarCircleResolution];
  params.shafaq = SHAFAQ[settings.shafaq];
  params.adjustments = { ...params.adjustments, ...settings.adjustments };
  params.rounding = ROUNDING[settings.rounding];
  return params;
}

export function computePrayerTimes(
  coords: LatLng,
  date: Date,
  settings: PrayerSettings,
): PrayerTimes {
  // A GPS fix can arrive as NaN before the first lock, and a corrupt or hand-edited manual
  // location can be out of range. Feeding either to adhan is unsafe two ways: out-of-range
  // but finite coordinates produce confidently-WRONG times, and NaN/garbage under the
  // default aqrabBalad polar resolver sends adhan into infinite recursion (it hunts for a
  // valid night that never comes) — a hard crash. So for invalid input, substitute NaN
  // coordinates and the no-op Unresolved resolver: every slot becomes an Invalid Date that
  // formatTime renders as "—" — honest, and crash-free. Valid coordinates are untouched.
  const valid = isValidLatLng(coords);
  const c = valid
    ? new Coordinates(coords.latitude, coords.longitude)
    : new Coordinates(Number.NaN, Number.NaN);
  const params = buildParams(settings, c);
  if (!valid) params.polarCircleResolution = PolarCircleResolution.Unresolved;
  const times = enforceChronologicalOrder(new PrayerTimes(c, date, params));
  if (valid) repairAsr(times, coords, date, settings);
  return times;
}

/** Below this noon altitude the sun casts no shadow the ʿAṣr rule can measure. */
const ASR_MIN_NOON_ALT_DEG = 1;
/** The latitude ʿAṣr is taken from must clear the horizon comfortably at noon. */
const ASR_SOURCE_NOON_ALT_DEG = 3;
/** The same step adhan's Aqrab al-Balad resolver walks toward the equator. */
const ASR_LATITUDE_STEP = 0.5;
const ASR_MAX_STEPS = 60;

const noonAltitude = (latitude: number, day: Date) =>
  90 - Math.abs(latitude - (solarParams(day).declRad * 180) / Math.PI);

const asrInOrder = ({ dhuhr, asr, maghrib }: PrayerTimes) => dhuhr < asr && asr < maghrib;

function roundToMinute(ms: number, rounding: PrayerSettings['rounding']): Date {
  if (rounding === 'none') return new Date(ms);
  const minutes = ms / 60_000;
  return new Date((rounding === 'up' ? Math.ceil(minutes) : Math.round(minutes)) * 60_000);
}

/**
 * ʿAṣr in the weeks around the polar night, by the rule islam.se uses (the owner's decision,
 * 2026-12-25; keep this and apps/web/src/lib/bonetider/prayer-times.ts the same).
 *
 * With the noon sun within about a degree of the horizon there is no shadow to measure, and the
 * search either wanders off or lands on a time that means nothing. ʿAṣr is then estimated the way
 * the polar night already is (Aqrab al-Balad): from the nearest latitude toward the equator where
 * the noon sun clears the horizon. What is taken over is ʿAṣr's PLACE in that afternoon, as a
 * fraction of the time from Ẓuhr to Maghrib, so it always falls inside the reader's own.
 *
 * A day without a Maghrib is left alone: there is no afternoon to divide.
 */
function repairAsr(times: PrayerTimes, coords: LatLng, day: Date, settings: PrayerSettings): void {
  const dhuhr = times.dhuhr.getTime();
  const maghrib = times.maghrib.getTime();
  if (!(dhuhr < maghrib)) return;
  if (asrInOrder(times) && noonAltitude(coords.latitude, day) >= ASR_MIN_NOON_ALT_DEG) return;
  const toward = coords.latitude >= 0 ? -1 : 1;
  for (let step = 1; step <= ASR_MAX_STEPS; step++) {
    const latitude = coords.latitude + toward * step * ASR_LATITUDE_STEP;
    if (noonAltitude(latitude, day) < ASR_SOURCE_NOON_ALT_DEG) continue;
    const source = new Coordinates(latitude, coords.longitude);
    const ref = new PrayerTimes(source, day, buildParams(settings, source));
    if (!asrInOrder(ref)) continue;
    const fraction =
      (ref.asr.getTime() - ref.dhuhr.getTime()) / (ref.maghrib.getTime() - ref.dhuhr.getTime());
    times.asr = roundToMinute(dhuhr + fraction * (maghrib - dhuhr), settings.rounding);
    return;
  }
}

/**
 * {@link computePrayerTimes} for the map's prayer lines, which keep one time the schedule leaves
 * out: ʿAṣr on a day without a night.
 *
 * With neither Maghrib nor ʿIshāʾ there is nothing to bound the search for ʿAṣr, and the schedule
 * prints a gap. The search itself is sound there: under the midnight sun the shadow reaches its
 * length in the afternoon as it does farther south, and a line that stopped at the boundary said
 * the opposite. The dark half of the year is the caller's to leave out (see field.ts).
 */
export function computeLineTimes(coords: LatLng, date: Date, settings: PrayerSettings): PrayerTimes {
  const c = new Coordinates(coords.latitude, coords.longitude);
  const raw = new PrayerTimes(c, date, buildParams(settings, c));
  const { asr } = raw;
  const times = enforceChronologicalOrder(raw);
  const wait = asr.getTime() - times.dhuhr.getTime();
  if (Number.isNaN(times.maghrib.getTime()) && Number.isNaN(times.isha.getTime()) &&
      wait > 0 && wait < 43_200_000) times.asr = asr;
  return times;
}

/**
 * adhan's polar-circle substitution (the default `polarCircleResolution` is AqrabBalad, which
 * borrows a nearby locality's angle when the true one doesn't exist) resolves each slot
 * INDEPENDENTLY, so different slots can come back from different reference days — and right at
 * the edge of the polar cutoff even the unsubstituted solvers return roots that are simply not
 * of this day. A schedule that reads out of order breaks the reader's trust in every number on
 * the screen, which is worse than a gap, so any slot that cannot be placed is invalidated the
 * same way an already-unresolvable polar slot is — Invalid Date, which formatTime renders as "–".
 *
 * **Ẓuhr is the anchor, and everything else is measured against it.** Ẓuhr is solar transit:
 * it exists on every day of the year at every latitude, needs no search, no twilight angle and
 * no substitution, and is therefore the only slot that is never wrong. Every other slot rides
 * something that can fail:
 *
 *  • **Sunrise** is plain geometry, but the solver returns a bogus root on the day the sun
 *    stops rising: at Kiruna on 11 December (polar resolution 'unresolved', a setting the
 *    Beräkning screen offers) adhan gives Sunrise 14:18 — after that day's own solar noon of
 *    11:37 — alongside a Maghrib of 01:03, in the small hours before it. So Sunrise must be
 *    before Ẓuhr, and Maghrib after it.
 *  • **Fajr** rides the high-latitude TWILIGHT RULE, an approximation that can wobble a few
 *    minutes past Sunrise right at the edge of the rule's own validity (see
 *    `polar-boundary.test.ts`, which pins the map's midnight-sun line to exactly where adhan's
 *    raw Sunrise goes NaN). It is checked against Sunrise and never the other way round.
 *    By the printed minute: the rule leaves Fajr some milliseconds past a whole minute that
 *    Sunrise stands on exactly, and that is the same time, not a contradiction.
 *  • **ʿAṣr** is the one slot found by a SHADOW-RATIO search, and in polar winter the sun never
 *    climbs enough for the ratio to occur, so the search falls through and wanders.
 *  • **ʿIshāʾ** rides the twilight rule like Fajr, so Maghrib bounds it, not the reverse.
 *
 * THE DIRECTION OF BLAME IS THE WHOLE POINT, and it is what the previous left-to-right chain
 * got wrong. That chain walked Sunrise→Ẓuhr→ʿAṣr→Maghrib→ʿIshāʾ invalidating whichever slot
 * regressed, which always meant the LATER one — so a single wanderer poisoned everything after
 * it. Measured over 2026 across every place from Malmö to Treriksröset and every settings
 * combination the app offers, ʿAṣr came back at 23:43 on a day whose sunset was 12:52
 * (Jokkmokk, 24 Dec), at 09:37 the NEXT morning (Treriksröset, 16 Jan), and — hanafi at Kiruna,
 * 9 Jan — THREE WEEKS later. In the chain, that runaway ʿAṣr became the high-water mark, and
 * Maghrib and ʿIshāʾ were both blanked for "regressing" past it: at Kiruna on 9 January the raw
 * library had Maghrib 13:03 and ʿIshāʾ 16:01 — correct, and exactly the two times a reader
 * wants on a day with two hours of sun — and the guard threw them away to protect an ʿAṣr that
 * belonged to another month. The dock showed "ʿAṣr 06:51" under "Ẓuhr 11:51" with both evening
 * rows empty (confirmed on an emulator). Anchored on Ẓuhr, an unplaceable slot can only ever
 * invalidate itself.
 *
 * ʿAṣr's upper bound is Maghrib, falling back to ʿIshāʾ when the day has no computable sunset.
 * With neither there is no night for ʿAṣr to precede, nothing to bound the search, and the
 * honest answer is the same gap the polar slots already show. Where the day has a Maghrib, the
 * schedule then fills an ʿAṣr left out here by estimate (see repairAsr); the map's lines do not.
 */
function enforceChronologicalOrder(times: PrayerTimes): PrayerTimes {
  const blank = (key: PrayerSlotKey): number => {
    times[key] = new Date(Number.NaN);
    return Number.NaN;
  };

  // No transit, no day. Reachable only through invalid coordinates, which computePrayerTimes
  // already forces down the Unresolved path — but anchoring on a value we have not checked is
  // exactly how the old chain went wrong, so it is checked.
  const dhuhr = times.dhuhr.getTime();
  if (Number.isNaN(dhuhr)) {
    for (const key of PRAYER_SLOT_KEYS) blank(key);
    return times;
  }

  // Morning, working outwards from noon: Sunrise before Ẓuhr, then Fajr before Sunrise —
  // or, on a day with no sunrise at all, before Ẓuhr.
  let sunrise = times.sunrise.getTime();
  if (Number.isNaN(sunrise) || sunrise > dhuhr) sunrise = blank('sunrise');
  const dawnBound = Number.isNaN(sunrise) ? dhuhr : sunrise;
  const fajr = times.fajr.getTime();
  if (Number.isNaN(fajr) || Math.floor(fajr / 60_000) > Math.floor(dawnBound / 60_000)) blank('fajr');
  else if (fajr > dawnBound) times.fajr = new Date(dawnBound);

  // Evening: Maghrib after Ẓuhr, then ʿIshāʾ after Maghrib — or, with no sunset, after Ẓuhr.
  let maghrib = times.maghrib.getTime();
  if (Number.isNaN(maghrib) || maghrib < dhuhr) maghrib = blank('maghrib');
  const nightStart = Number.isNaN(maghrib) ? dhuhr : maghrib;
  let isha = times.isha.getTime();
  if (Number.isNaN(isha) || isha < nightStart) isha = blank('isha');

  // ʿAṣr last, because it is bounded on both sides by slots that have now been vetted: after
  // Ẓuhr, and before the night that survived above.
  const nightBound = Number.isNaN(maghrib) ? isha : maghrib;
  const asr = times.asr.getTime();
  if (Number.isNaN(asr) || Number.isNaN(nightBound) || asr < dhuhr || asr > nightBound) {
    blank('asr');
  }
  return times;
}

/**
 * The six daily prayers plus sunrise, in chronological order.
 *
 * Re-exported from settings/types rather than re-listed: that module owns the slot key
 * set because it must not import from here (see PRAYER_SLOT_KEYS for why the single list
 * matters). This name is the one the prayer domain reads by, and it stays the same tuple.
 */
export const PRAYER_ORDER = PRAYER_SLOT_KEYS;
export type PrayerKey = PrayerSlotKey;

/**
 * The prayer to treat as "current / next" at the instant `now` (ms epoch): the first in
 * the day's chronological order whose time is AT OR AFTER `now`. Returns null when every
 * prayer has already passed (callers then roll over to tomorrow's Fajr). Prayers adhan
 * couldn't resolve (Invalid Date → NaN, e.g. polar) are skipped, never selected.
 *
 * The boundary is INCLUSIVE (`>=`) on purpose. The dock lets the user time-travel by
 * tapping a prayer row, which lands the clock exactly on that prayer's time; with a strict
 * `>` the prayer didn't count as "after" itself, so the prayer AFTER it lit up instead —
 * tap Ẓuhr, ʿAṣr highlighted (the bug this guards). Landing exactly on a prayer should
 * select THAT prayer. In live mode the choice is unobservable: the clock ticks every 30 s
 * so `now` never equals a prayer to the millisecond, and at exact equality the just-arrived
 * prayer is the right "current" answer anyway.
 */
export function nextPrayerKeyAt(times: PrayerTimes, now: number): PrayerKey | null {
  for (const key of PRAYER_ORDER) {
    if (key === 'sunrise') continue;
    const at = times[key].getTime();
    if (Number.isFinite(at) && at >= now) return key;
  }
  return null;
}

export interface NextPrayer {
  key: PrayerKey;
  at: number;
  /** True when this prayer belongs to the day AFTER the one being viewed — so it is not in
   *  the schedule list above and needs naming in the hero. Called `nextDay` rather than
   *  `tomorrow` because "tomorrow" is actively wrong once the user can view other days: past
   *  ʿIshāʾ on a day three ahead, this is the day FOUR ahead. */
  nextDay: boolean;
  /** The slot was calculated for the previous calendar date. */
  previousDay?: true;
}

/** Earliest obligatory occurrence across the viewed date and its neighbours.
 * Previous Isha can fall after midnight and northern Fajr before it. Older callers
 * that only have the following Fajr can still pass its epoch. */
export function selectNextPrayer(
  times: PrayerTimes,
  nextDay: number | PrayerTimes | null,
  now: number,
  previousTimes?: PrayerTimes,
): NextPrayer | null {
  let best: NextPrayer | null = null;
  for (const [day, offset] of [[previousTimes, -1], [times, 0], [nextDay, 1]] as const) {
    if (day == null) continue;
    const key = typeof day === 'number' ? 'fajr' : nextPrayerKeyAt(day, now);
    if (!key) continue;
    const at = typeof day === 'number' ? day : day[key].getTime();
    if (Number.isFinite(at) && at >= now && (!best || at < best.at)) {
      best = { key, at, nextDay: offset === 1, ...(offset === -1 && { previousDay: true }) };
    }
  }
  return best;
}

// Prayer names in academic Arabic transliteration (DIN 31635 / ALA-LC style):
//   ʿayn  = ʿ        ḍ = emphatic d        ī = long i
//   hamza = ʾ        ḥ = pharyngeal h      ū = long u
//                    ṣ = emphatic s        ā = long a
//                    ẓ = emphatic z
//
// The Swedish translation in PRAYER_SWEDISH_NAMES sits as a muted second line
// under the transliterated name in places that have room (Förhandsvisning). Sunrise
// (Shurūq) is included here even though it's a *marker* not a prayer — the
// user expects to see the same label everywhere a prayer time appears.
export const PRAYER_LABELS: Record<PrayerKey, string> = {
  fajr: 'Fajr',
  sunrise: 'Shurūq',
  dhuhr: 'Ẓuhr',
  asr: 'ʿAṣr',
  maghrib: 'Maghrib',
  isha: 'ʿIshāʾ',
};

/**
 * Swedish translations, paired with the transliterated name in two-line displays.
 *  – Fajr     → Gryningsbönen   (true dawn, before sunrise)
 *  – Shurūq   → Soluppgång      (the marker — end of fajr-time)
 *  – Ẓuhr     → Middagsbönen    (sun past zenith)
 *  – ʿAṣr     → Eftermiddagsbönen (shadow = object length)
 *  – Maghrib  → Solnedgångsbönen (right after sunset)
 *  – ʿIshāʾ   → Nattbönen       (after twilight ends)
 */
export const PRAYER_SWEDISH_NAMES: Record<PrayerKey, string> = {
  fajr: 'Gryningsbönen',
  sunrise: 'Soluppgång',
  dhuhr: 'Middagsbönen',
  asr: 'Eftermiddagsbönen',
  maghrib: 'Solnedgångsbönen',
  isha: 'Nattbönen',
};

/**
 * Format a prayer-time Date for display, 24-hour, in the app's display zone (see
 * lib/zone-time — the device's own zone, defaulting to Europe/Stockholm). Returns
 * '–' for slots adhan could not compute (Invalid Date), which happens above the Arctic
 * Circle when polar resolution is 'unresolved'.
 *
 * The LOCALE stays sv-SE regardless of where the phone is: this is a Swedish app, Sweden
 * uses the 24-hour clock exclusively, and a reader abroad wants their prayer times in the
 * same shape as the rest of the interface — not suddenly in AM/PM because the handset is
 * set to en-US.
 */
// Built once and reused: formatTime renders every prayer row and re-runs on each
// clock tick (PrayerDock), so a per-call Intl.DateTimeFormat construction was pure
// overhead. Cached null if the runtime lacks full Intl tz data, so fallbackFormat
// still fires exactly as before.
//
// Keyed on the zone rather than a bare singleton, which is what makes setDisplayZone take
// effect here: the cache invalidates itself the first time the zone it was built for is no
// longer the zone in force. A plain `let timeFmt` would have gone on printing Stockholm
// times for the rest of the session.
let timeFmt: { zone: string; fmt: Intl.DateTimeFormat | null } | undefined;
function getTimeFmt(): Intl.DateTimeFormat | null {
  const zone = getDisplayZone();
  if (timeFmt?.zone === zone) return timeFmt.fmt;
  try {
    timeFmt = {
      zone,
      fmt: new Intl.DateTimeFormat('sv-SE', { timeZone: zone, hour: '2-digit', minute: '2-digit' }),
    };
  } catch {
    timeFmt = { zone, fmt: null };
  }
  return timeFmt.fmt;
}

export function formatTime(date: Date | null | undefined): string {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '–';
  const fmt = getTimeFmt();
  if (fmt) {
    try {
      // Some ICU builds render the sv-SE time separator as "." instead of ":"
      // (see prayer-times.dst.test.ts). Normalise so app, widget and
      // notifications always show one separator, matching fallbackFormat.
      return fmt.format(date).replace('.', ':');
    } catch {
      // fall through to the fixed-offset fallback below
    }
  }
  // Hermes without full Intl tz data: fall back to a fixed Swedish offset. This one stays
  // Sweden-shaped even for a reader abroad — there is no tz database to consult, so the
  // only alternatives are the app's own readership or raw UTC, and UTC is nobody's clock.
  // Unreachable on any runtime with ICU, which is every shipping build.
  return fallbackFormat(date);
}

// Last-Sunday-of-`month0` at 01:00 UTC — the EU daylight-saving switch instants.
// Day 0 of the *next* month is the last day of this one; stepping back its weekday
// lands on that month's final Sunday. (UTC throughout, so it's leap/zone-safe.)
function lastSundayOneAmUTC(year: number, month0: number): number {
  const lastDay = new Date(Date.UTC(year, month0 + 1, 0));
  const lastSunday = lastDay.getUTCDate() - lastDay.getUTCDay();
  return Date.UTC(year, month0, lastSunday, 1, 0, 0);
}

// Whether `date` falls in Swedish summer time (CEST, UTC+2) vs winter (CET, UTC+1).
// EU DST runs from the last Sunday of March to the last Sunday of October, both
// switching at 01:00 UTC. The previous code used a crude month window (March–October
// flat), which rendered the transition weeks an hour off — late March before the
// switch, and late October after it. This honours the real boundary.
function isStockholmSummer(date: Date): boolean {
  const t = date.getTime();
  const year = date.getUTCFullYear();
  return t >= lastSundayOneAmUTC(year, 2) && t < lastSundayOneAmUTC(year, 9);
}

// Crude fixed-offset fallback (CET/CEST) — only used if Intl timeZone support is
// missing (Hermes without full ICU). Good enough to never show a raw UTC string to
// the user. Exported only so the DST boundary logic is directly unit-testable; the
// canonical path is the Intl formatter above. Stays pure (no Intl, no allocation
// beyond two Dates) so a missing-ICU runtime can rely on it.
export function fallbackFormat(date: Date): string {
  const offsetHours = isStockholmSummer(date) ? 2 : 1;
  const shifted = new Date(date.getTime() + offsetHours * 3600_000);
  const hours = shifted.getUTCHours();
  const minutes = shifted.getUTCMinutes();
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

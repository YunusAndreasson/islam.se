// The one line under the dock's Hijri date: what is out of the ordinary about the day on
// view, or nothing. Most days say nothing, and that is what makes the line worth reading.
//
// ONE LINE, NEVER TWO, so the facts are ranked by what the reader loses by missing them: the
// clock change moves every time on the screen by an hour, the crescent is there for half an
// hour, tomorrow's name can still decide a fast, and today's name is the date in words.
//
// WHAT IT WILL NOT SAY. That a month begins, that anything must or must not be done, or
// »i morgon ʿĪd«: that day is the mosque's to announce. The names come from the arithmetic
// calendar and move with the reader's own offset, like the Hijri date they stand beside.
import { toHijri } from '@/lib/hijri';
import { type HilalWatch, hilalWatch } from '@/lib/moon/hilal-watch';
import { dayMark, type MarkKind } from '@/lib/moon/month';
import { formatTime, type LatLng } from '@/lib/prayer-times';
import { startOfZoneDay, zoneParts, zonePrayerDate } from '@/lib/zone-time';

const HOUR_MS = 3_600_000;

/** Marks that hold for a whole stretch of a month. The date already says them, every day. */
const MONTH_WIDE: readonly MarkKind[] = ['ramadan', 'lastTen', 'tenDays'];

/** The months whose END is an evening people go out for: Shaʿbān, Ramaḍān and Dhū al-qaʿda,
 *  before Ramaḍān, ʿīd al-fiṭr and the ten days. */
const AWAITED_AFTER: readonly number[] = [8, 9, 11];
/** The first day of a month {@link hilalWatch} can call `coming`. Asked before it, because it
 *  searches the ephemeris and nothing else here does. */
const FIRST_WATCH_DAY = 27;

export interface DayLineInput {
  coords: LatLng;
  /** Start of the day on view, epoch ms (startOfZoneDay). */
  dayStart: number;
  /** The reader's own shift of the Hijri date, `settings.hijriOffset`. */
  hijriOffset: number;
  /**
   * The clock, when the day on view is TODAY and the dock is live. Null while the reader looks
   * at another day or at another hour: »i kväll« and »i morgon« are only true now, so a day
   * that is browsed gets its own name and nothing else.
   */
  live: {
    now: number;
    /** Today's Ẓuhr, epoch ms. Tomorrow is not brought up before it. */
    dhuhr: number;
  } | null;
}

/**
 * The line for the day on view, ready to print and to speak, or null.
 *
 * Cheap enough for the dock's own clock: a few date conversions. The crescent search, which is
 * not, is reached on at most four days in three of the year's months and is then remembered.
 */
export function dayLine({ coords, dayStart, hijriOffset, live }: DayLineInput): string | null {
  const afternoon = live !== null && live.now >= live.dhuhr;
  if (afternoon) {
    const change = clockChange(dayStart);
    if (change) return change;
  }

  const hijri = toHijri(zonePrayerDate(dayStart), hijriOffset);
  if (live && hijri.day >= FIRST_WATCH_DAY && AWAITED_AFTER.includes(hijri.month)) {
    const line = crescent(crescentOn(coords, dayStart, hijriOffset), dayStart, live.now);
    if (line) return line;
  }

  const today = dayMark(hijri.month, hijri.day);
  if (afternoon) {
    const next = toHijri(zonePrayerDate(dayStart, 1), hijriOffset);
    const mark = dayMark(next.month, next.day);
    // `sunna`: the line is there because a voluntary fast is decided the evening before. That
    // leaves out ʿīd and tashrīq, and the white days of Ramaḍān, when everyone fasts anyway.
    if (mark?.fast === 'sunna' && !MONTH_WIDE.includes(mark.kind)) {
      if (mark.kind !== 'white') return `I morgon är det ${mark.label}.`;
      // Only the 13th begins them: in Dhū al-ḥijja the 13th is tashrīq and the 14th is not first.
      if (next.day === 13) return 'I morgon börjar de vita dagarna.';
    }
  }
  return today && !MONTH_WIDE.includes(today.kind) ? today.label : null;
}

/**
 * The night the clock changes, if it is the coming one.
 *
 * Read off the wall clock from midday to midday, not off the length of tomorrow: where the
 * change comes at midnight (Cairo in October) it is TODAY that has 25 hours. Changes of other
 * than an hour are left out, since the sentence says one.
 */
function clockChange(dayStart: number): string | null {
  const midday = dayStart + 12 * HOUR_MS;
  const wall = (at: number) => {
    const { h, mi } = zoneParts(at);
    return h * 60 + mi;
  };
  const minutes = wall(midday + 24 * HOUR_MS) - wall(midday);
  if (minutes === 60) return 'I natt ställs klockan fram – i morgon är tiderna omkring en timme senare.';
  if (minutes === -60) return 'I natt ställs klockan tillbaka – i morgon är tiderna omkring en timme tidigare.';
  return null;
}

let lastWatch: { key: string; watch: HilalWatch | null } | undefined;
function crescentOn({ latitude, longitude }: LatLng, dayStart: number, hijriOffset: number): HilalWatch | null {
  const key = [latitude, longitude, dayStart, hijriOffset].join();
  if (lastWatch?.key !== key) lastWatch = { key, watch: hilalWatch({ latitude, longitude }, dayStart, hijriOffset) };
  return lastWatch.watch;
}

/** Only an evening that is TONIGHT, can be seen from here and has not passed its best moment.
 *  A sky without that evening is left to the Moon screen, which has room to say why. */
function crescent(watch: HilalWatch | null, dayStart: number, now: number): string | null {
  if (watch?.when !== 'coming' || watch.evening.kind !== 'evaluated') return null;
  const { sunset, bestTime, verdict } = watch.evening;
  if (startOfZoneDay(sunset.getTime()) !== dayStart || now >= bestTime.getTime()) return null;
  const how = verdict.band === 'optical' ? ' med kikare' : '';
  return `Nymånen ${watch.sought ? 'söks' : 'kan ses'}${how} i kväll, bäst omkring ${formatTime(bestTime)}.`;
}

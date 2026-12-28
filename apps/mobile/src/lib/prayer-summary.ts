import type { PrayerTimes } from 'adhan';
import { UNNAMED_PLACE } from './location/resolve';
import { PRAYER_LABELS, PRAYER_ORDER, type NextPrayer } from './prayer-times';
import { relativeDayLabel } from './relative-day';
import { startOfZoneDay } from './zone-time';

// A timetable's Fajr can be this evening, and its Isha can fall after midnight.
// Label the prayer by its actual day, independent of the selected timetable.
export function prayerDayLabel(at: number, todayStart: number) {
  const offset = Math.round((startOfZoneDay(at) - todayStart) / 86_400_000);
  return offset === 0 ? null : relativeDayLabel(offset);
}

export function prayerCountdown(ms: number) {
  if (ms <= 0) return { kind: 'now', text: 'nu' } as const;
  if (ms < 60_000) return { kind: 'soon', text: 'om mindre än 1 min' } as const;

  const minutes = Math.round(ms / 60_000);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const text = 'om ' + [h && h + ' tim', m && m + ' min'].filter(Boolean).join(' ');
  return { kind: 'duration', h, m, text } as const;
}

// Keep sunrise out of the prayer order. Only the live summary counts down to it.
export function activeFajrEnd(now: number, days: [PrayerTimes, PrayerTimes, PrayerTimes]): NextPrayer | null {
  for (const [index, day] of days.entries()) {
    const at = day.sunrise.getTime();
    if (day.fajr.getTime() <= now && now < at) {
      return { key: 'sunrise', at, nextDay: index === 2, ...(index === 0 && { previousDay: true }) };
    }
  }
  return null;
}

/** How long a prayer that has just begun keeps the headline. */
export const ARRIVAL_MS = 10 * 60_000;

/** Whether a prayer that began at `at` still has the headline. Two prayers minutes apart leave
 *  no room for it: the one still to come matters more. Shurūq is not a prayer. */
export function keepsHeadline({ key, at }: Pick<NextPrayer, 'key' | 'at'>, now: number, upcoming: { at: number } | null | undefined) {
  return key !== 'sunrise' && at <= now && now - at < ARRIVAL_MS && (!upcoming || upcoming.at - at >= 2 * ARRIVAL_MS);
}

/** The slot that began last. Days are yesterday's, today's and tomorrow's timetable, as for
 *  {@link activeFajrEnd}. */
export function latestSlot(now: number, days: [PrayerTimes, PrayerTimes, PrayerTimes]): NextPrayer | null {
  let latest: NextPrayer | null = null;
  for (const [index, day] of days.entries()) {
    for (const key of PRAYER_ORDER) {
      const at = day[key].getTime();
      if (at <= now && (!latest || at > latest.at)) latest = { key, at, nextDay: index === 2, ...(index === 0 && { previousDay: true }) };
    }
  }
  return latest;
}

/** The reader's place as it reads inside a sentence. Two of the labels are not names: a fix
 *  far from every Swedish town is »Din plats«, and the default town carries a note. */
export function placeInSentence(label: string) {
  if (label === UNNAMED_PLACE) return { at: 'där du är', from: 'härifrån' };
  const name = label.replace(/ \(standard\)$/, '');
  return { at: `i ${name}`, from: `från ${name}` };
}

export function cityComparison(event: Pick<NextPrayer, 'key' | 'at'>, home: PrayerTimes, label: string) {
  const local = home[event.key].getTime();
  const minutes = Math.floor(event.at / 60000) - Math.floor(local / 60000);
  if (!Number.isFinite(minutes) || Math.abs(minutes) < 2) return;
  const name = event.key === 'sunrise' ? 'Soluppgång' : PRAYER_LABELS[event.key];
  const h = Math.floor(Math.abs(minutes) / 60);
  const m = Math.abs(minutes) % 60;
  const span = [h && `${h} tim`, m && `${m} min`].filter(Boolean).join(' ');
  return `${name} ${span} ${minutes > 0 ? 'senare' : 'tidigare'} än ${placeInSentence(label).at}`;
}

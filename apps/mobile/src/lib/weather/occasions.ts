// The days a forecast is read differently: the Friday the reader walks to the mosque, and
// the days the Moon sheet already marks.
import { toHijri } from '@/lib/hijri';
import { dayMark, type MarkKind } from '@/lib/moon/month';
import { zonePrayerDate } from '@/lib/zone-time';

export type Occasion = { kind: MarkKind | 'jumuah'; label: string };

// A month-wide mark would sit on every row of a week and say nothing about any of them.
const NAMED: readonly MarkKind[] = ['eid', 'arafa', 'ashura', 'tasua', 'tashriq', 'white'];

/**
 * What a civil day is, beyond its weekday.
 *
 * ʿĪd outranks Friday: it is the larger gathering, and the one a reader plans around. The
 * date comes from the same arithmetic calendar, shifted by the same setting, as the Moon
 * sheet's — so the two screens cannot name different days, and the caveat printed there
 * (follow your mosque) covers this row too.
 */
export function occasion(dayStart: number, hijriOffset: number): Occasion | undefined {
  const date = zonePrayerDate(dayStart);
  const hijri = toHijri(date, hijriOffset);
  const mark = dayMark(hijri.month, hijri.day);
  if (mark?.kind === 'eid') return { kind: 'eid', label: mark.label };
  if (date.getDay() === 5) return { kind: 'jumuah', label: 'Jumuʿah' };
  if (mark && NAMED.includes(mark.kind)) return { kind: mark.kind, label: mark.label };
  return undefined;
}

const WEEKDAYS = ['söndag', 'måndag', 'tisdag', 'onsdag', 'torsdag', 'fredag', 'lördag'];
/** The Swedish weekday of a civil day, lower case as Swedish writes it. */
export const weekday = (dayStart: number) => WEEKDAYS[zonePrayerDate(dayStart).getDay()]!;

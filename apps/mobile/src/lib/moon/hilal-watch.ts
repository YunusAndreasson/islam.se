// When is anyone looking for a crescent — and for which one?
//
// Lifted out of app/manen.tsx so the weather screen can ask the same question and get the
// same evening: a forecast for the sky over a sighting has to be about the sighting the Moon
// screen names, or the two screens send the reader out on different nights.
import { hijriMonthLength, toHijri } from '@/lib/hijri';
import type { LatLng } from '@/lib/prayer-times';
import { zonePrayerDate } from '@/lib/zone-time';

import { lastNewMoon, nextPhases } from './ephemeris';
import { type DecisiveEvening, firstVisibleEvening } from './hilal';

/** How close to a month's edge the crescent stops being a curiosity and becomes the
 *  question. Three days either side: the 29th is when a sighting is attempted, the 1st–3rd
 *  is when someone checks whether the month really began when the calendar said. */
export const HILAL_TAIL_DAYS = 3;

export type HilalWatch = { day: Date; evening: DecisiveEvening; when: 'coming' | 'past' };

/**
 * The crescent evening that is live on this civil day, or null in the middle of a month.
 *
 * At the end of a month the next conjunction is this month's boundary, so the evening is a
 * forecast (`coming`). At the start of one the boundary is behind us, and the useful
 * evening is the one the crescent already in the sky first became visible from here
 * (`past` — though on the first days of a month that evening can still be tonight).
 */
export function hilalWatch(coords: LatLng, dayStart: number, hijriOffset: number): HilalWatch | null {
  const hijri = toHijri(zonePrayerDate(dayStart), hijriOffset);
  const monthLength = hijriMonthLength(hijri.year, hijri.month);
  const when = hijri.day > monthLength - HILAL_TAIL_DAYS ? 'coming' : hijri.day <= HILAL_TAIL_DAYS ? 'past' : null;
  if (!when) return null;
  const conjunction = when === 'coming' ? nextPhases(new Date(dayStart)).newMoon : lastNewMoon(new Date(dayStart));
  const found = conjunction ? firstVisibleEvening(coords, conjunction) : null;
  return found ? { ...found, when } : null;
}

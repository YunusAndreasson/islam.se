// When is anyone looking for a crescent — and for which one?
//
// Lifted out of app/manen.tsx so the weather screen can ask the same question and get the
// same evening: a forecast for the sky over a sighting has to be about the sighting the Moon
// screen names, or the two screens send the reader out on different nights.
import { hijriMonthLength, toHijri } from '@/lib/hijri';
import type { LatLng } from '@/lib/prayer-times';
import { addZoneDays, zonePrayerDate } from '@/lib/zone-time';

import { lastNewMoon } from './ephemeris';
import { type DecisiveEvening, firstVisibleEvening } from './hilal';

/** How close to a month's edge the crescent stops being a curiosity and becomes the
 *  question. Three days either side: the 29th is when a sighting is attempted, the 1st–3rd
 *  is when someone checks whether the month really began when the calendar said. */
const HILAL_TAIL_DAYS = 3;

/** Half a lunation: the last conjunction before this many days past a month's edge is the
 *  one nearest that edge, on either side of it. */
const HALF_LUNATION_DAYS = 14;

export type HilalWatch = {
  day: Date;
  evening: DecisiveEvening;
  when: 'coming' | 'past';
  /** Whether that evening decides anything. No month has a 31st day: from the 30th on the new
   *  one begins whatever is seen, so the crescent can be seen then but is not looked FOR. */
  sought: boolean;
};

/**
 * The crescent evening that is live on this civil day, or null in the middle of a month.
 *
 * Both ends of a month ask about the same thing, the conjunction nearest the month's edge,
 * and so name the same evening. It is found from the EDGE and never from today: by the
 * calendar's 29th that conjunction has usually happened already, and »the next new moon«
 * then answered with the one a month later. On the eve of Ramaḍān 1448 (7 February 2027)
 * the screen sent the reader out on 9 March.
 *
 * At the end of a month the evening is a forecast (`coming`), unless the crescent has run
 * ahead of the calendar and that evening is already behind us. At the start of one it is
 * `past`, though on the first days of a month it can still be tonight. So `when` tells which
 * end of the month is asking; what is over and what is ahead comes from the clock.
 */
export function hilalWatch(coords: LatLng, dayStart: number, hijriOffset: number): HilalWatch | null {
  const hijri = toHijri(zonePrayerDate(dayStart), hijriOffset);
  const monthLength = hijriMonthLength(hijri.year, hijri.month);
  const when = hijri.day > monthLength - HILAL_TAIL_DAYS ? 'coming' : hijri.day <= HILAL_TAIL_DAYS ? 'past' : null;
  if (!when) return null;
  // The first of the month this edge opens: the one ahead, or the one we are in.
  const edge = addZoneDays(dayStart, (when === 'coming' ? monthLength : 0) + 1 - hijri.day);
  const conjunction = lastNewMoon(new Date(addZoneDays(edge, HALF_LUNATION_DAYS)));
  const found = firstVisibleEvening(coords, conjunction);
  if (!found) return null;
  const on = toHijri(zonePrayerDate(found.day.getTime()), hijriOffset);
  return {
    ...found,
    when: found.day.getTime() < dayStart ? 'past' : when,
    sought: when === 'coming' && on.month === hijri.month && on.day < 30,
  };
}

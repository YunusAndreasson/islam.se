// Which crescent the screen talks about. The evening itself (where the Moon stands, what can
// be seen) is pinned in hilal.test.ts; this is the choice of lunation, which is what sent a
// reader out a month late.
import { describe, expect, it } from '@jest/globals';

import { hijriMonthLength, toHijri } from '@/lib/hijri';
import { addZoneDays, startOfZoneDay, zoneParts, zonePrayerDate } from '@/lib/zone-time';

import { hilalWatch } from './hilal-watch';

const STOCKHOLM = { latitude: 59.3293, longitude: 18.0686 };
const day = (y: number, m: number, d: number) => startOfZoneDay(Date.UTC(y, m - 1, d, 11));
const evening = (dayStart: number, offset = 0) => {
  const watch = hilalWatch(STOCKHOLM, dayStart, offset);
  if (!watch) return null;
  const { y, mo, d } = zoneParts(watch.day.getTime());
  return { when: watch.when, on: [y, mo, d].join('-') };
};

describe('hilalWatch', () => {
  // THE BUG THIS EXISTS FOR. By the 29th the conjunction has usually happened already, and
  // asking for the next one answered with 9 March on the eve of Ramaḍān 1448, and with
  // 7 April on the eve of ʿīd.
  it('names the crescent at hand on the eve of Ramaḍān and of ʿīd, not the one a month later', () => {
    expect(evening(day(2027, 2, 7))).toEqual({ when: 'coming', on: '2027-2-7' });
    expect(evening(day(2027, 3, 8))).toEqual({ when: 'coming', on: '2027-3-9' });
  });

  it('names one and the same evening from the last days of a month into the next', () => {
    const named = [5, 6, 7, 8, 9, 10].map((d) => evening(day(2027, 2, d))?.on);
    expect(new Set(named)).toEqual(new Set(['2027-2-7']));
  });

  // With the date shifted to follow a local sighting, the calendar can run behind the sky.
  it('speaks of an evening that has been as past, even before the month is out', () => {
    // 19 February 2026 is the 29th of Shaʿbān two days back; the crescent stood there the 18th.
    expect(evening(day(2026, 2, 19), -2)).toEqual({ when: 'past', on: '2026-2-18' });
  });

  it('stays at the month’s own edge for every offset the settings allow', () => {
    for (const offset of [-2, -1, 0, 1, 2]) {
      for (let at = day(2026, 1, 1); at < day(2028, 1, 1); at = addZoneDays(at, 1)) {
        const watch = hilalWatch(STOCKHOLM, at, offset);
        const hijri = toHijri(zonePrayerDate(at), offset);
        const left = hijriMonthLength(hijri.year, hijri.month) - hijri.day;
        expect(watch !== null).toBe(left < 3 || hijri.day <= 3);
        if (!watch) continue;
        const edge = addZoneDays(at, left < 3 ? left + 1 : 1 - hijri.day);
        expect(Math.abs(watch.day.getTime() - edge) / 86_400_000).toBeLessThan(8);
        if (watch.when === 'coming') expect(watch.day.getTime()).toBeGreaterThanOrEqual(at);
      }
    }
  });
});

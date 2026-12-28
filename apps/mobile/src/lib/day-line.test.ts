// The line under the Hijri date. Most of what can go wrong is saying something on a day that
// has nothing, or saying »i kväll« and »i morgon« when they are not true, so the quiet days
// and the edges get as much attention as the named ones.
import { afterEach, describe, expect, it, jest } from '@jest/globals';

import * as watch from '@/lib/moon/hilal-watch';
import { computePrayerTimes, type LatLng } from '@/lib/prayer-times';
import { DEFAULT_SETTINGS } from '@/lib/settings/types';
import { addZoneDays, DEFAULT_ZONE, setDisplayZone, startOfZoneDay, zonePrayerDate } from '@/lib/zone-time';

import { dayLine } from './day-line';

const STOCKHOLM = { latitude: 59.3293, longitude: 18.0686 };
const MALMO = { latitude: 55.605, longitude: 13.0038 };
const KIRUNA = { latitude: 67.8558, longitude: 20.2253 };
const HOUR = 3_600_000;

const day = (y: number, m: number, d: number) => startOfZoneDay(Date.UTC(y, m - 1, d, 12));
const dhuhrOf = (coords: LatLng, dayStart: number) =>
  computePrayerTimes(coords, zonePrayerDate(dayStart), DEFAULT_SETTINGS).dhuhr.getTime();

/** The dock at one moment of `dayStart`: `before` or after Ẓuhr, or looking at it from afar. */
function line(dayStart: number, when: 'browsed' | 'morning' | 'afternoon' | number = 'afternoon',
  { coords = STOCKHOLM, hijriOffset = 0 }: { coords?: LatLng; hijriOffset?: number } = {}) {
  const dhuhr = dhuhrOf(coords, dayStart);
  const now = typeof when === 'number' ? when : when === 'afternoon' ? dhuhr : dhuhr - 1;
  return dayLine({ coords, dayStart, hijriOffset, live: when === 'browsed' ? null : { now, dhuhr } });
}

afterEach(() => {
  setDisplayZone(DEFAULT_ZONE);
  jest.restoreAllMocks();
});

describe('an ordinary day', () => {
  it('has no line at any hour', () => {
    // 21 Rajab 1448.
    for (const when of ['browsed', 'morning', 'afternoon'] as const) expect(line(day(2026, 12, 30), when)).toBeNull();
  });

  it('does not repeat what the month’s own name says', () => {
    // 3 and 21 Ramaḍān 1448, and 3 Dhū al-ḥijja.
    for (const at of [day(2027, 2, 10), day(2027, 2, 28), day(2027, 5, 10)]) expect(line(at)).toBeNull();
  });

  it('leaves most of the year quiet', () => {
    let lines = 0;
    for (let i = 0; i < 365; i++) if (line(addZoneDays(day(2026, 12, 23), i))) lines++;
    expect(lines).toBeGreaterThan(50);
    expect(lines).toBeLessThan(75);
  });
});

describe('the named days', () => {
  it('names the day on view, whichever day the reader has stepped to', () => {
    const named = [[2026, 12, 23], [2027, 5, 15], [2027, 5, 16], [2027, 5, 17], [2027, 6, 15], [2027, 3, 9]] as const;
    expect(named.map(([y, m, d]) => line(day(y, m, d), 'browsed'))).toEqual([
      'Vita dagarna', 'ʿArafa-dagen', 'ʿId al-aḍḥā', 'Tashrīq-dagarna', 'ʿAshura', 'ʿId al-fiṭr',
    ]);
  });

  it('says it the afternoon before, when a voluntary fast can still be decided', () => {
    // 8 Dhū al-ḥijja, 8 and 9 Muḥarram, and 12 Rajab.
    expect(line(day(2027, 5, 14))).toBe('I morgon är det ʿArafa-dagen.');
    expect(line(day(2027, 6, 13))).toBe('I morgon är det Tasuʿa.');
    expect(line(day(2027, 6, 14))).toBe('I morgon är det ʿAshura.');
    expect(line(day(2026, 12, 21))).toBe('I morgon börjar de vita dagarna.');
  });

  it('brings tomorrow up neither before Ẓuhr nor while another day is on view', () => {
    expect(line(day(2027, 5, 14), 'morning')).toBeNull();
    expect(line(day(2027, 5, 14), 'browsed')).toBeNull();
    // On 9 Muḥarram the day's own name stands until then.
    expect(line(day(2027, 6, 14), 'morning')).toBe('Tasuʿa');
  });

  it('does not announce ʿīd: that evening keeps the name of its own day', () => {
    expect(line(day(2027, 5, 15))).toBe('ʿArafa-dagen');
    expect(line(day(2027, 3, 8)) ?? '').not.toMatch(/morgon/);
  });

  it('does not begin the white days in Ramaḍān, nor on the 14th after tashrīq', () => {
    // 12 Ramaḍān: the reader fasts tomorrow whatever the day is called.
    expect(line(day(2027, 2, 19))).toBeNull();
    // 13 Dhū al-ḥijja.
    expect(line(day(2027, 5, 19))).toBe('Tashrīq-dagarna');
    expect(line(day(2027, 5, 20))).toBe('Vita dagarna');
  });

  it('moves with the reader’s own Hijri date', () => {
    const arafa = (hijriOffset: number) =>
      [14, 15, 16].map((d) => line(day(2027, 5, d), 'browsed', { hijriOffset }));
    expect(arafa(0)).toEqual([null, 'ʿArafa-dagen', 'ʿId al-aḍḥā']);
    expect(arafa(1)).toEqual(['ʿArafa-dagen', 'ʿId al-aḍḥā', 'Tashrīq-dagarna']);
    expect(arafa(-1)).toEqual([null, null, 'ʿArafa-dagen']);
    expect(line(day(2027, 5, 13), 'afternoon', { hijriOffset: 1 })).toBe('I morgon är det ʿArafa-dagen.');
    expect(line(day(2027, 5, 15), 'afternoon', { hijriOffset: -1 })).toBe('I morgon är det ʿArafa-dagen.');
  });
});

// Umm al-Qura is worked out for Mecca, so a month often begins there before the crescent can be
// seen from Sweden: in 2027–2029 every awaited evening is the 30th here, or the 1st.
describe('the crescent evening', () => {
  it('stands on the evening itself, with the time to look and what it takes', () => {
    // The 30th of Shaʿbān. Ramaḍān begins tomorrow whatever is seen, so »kan ses« and not »söks«.
    expect(line(day(2027, 2, 7), 'morning')).toBe('Nymånen kan ses med kikare i kväll, bäst omkring 16:51.');
    expect(line(day(2027, 2, 7), 'morning', { coords: MALMO })).toBe('Nymånen kan ses i kväll, bäst omkring 17:24.');
  });

  it('says that it is sought where the reader’s own month is still open', () => {
    // A day behind, 7 February is the 29th, and the evening settles the month.
    expect(line(day(2027, 2, 7), 'morning', { hijriOffset: -1 })).toBe('Nymånen söks med kikare i kväll, bäst omkring 16:51.');
  });

  it('gives way to the name of the day once the month has begun', () => {
    // 9 March 2027: the crescent of Shawwāl is first seen here on the evening of ʿīd itself.
    expect(line(day(2027, 3, 8))).toBeNull();
    expect(line(day(2027, 3, 9))).toBe('ʿId al-fiṭr');
  });

  it('is gone the day before, the day after, on another day’s view and past the best moment', () => {
    expect(line(day(2027, 2, 6))).toBeNull();
    expect(line(day(2027, 2, 8))).toBeNull();
    expect(line(day(2027, 2, 7), 'browsed')).toBeNull();
    const best = Date.UTC(2027, 1, 7, 15, 50);
    expect(line(day(2027, 2, 7), best)).toMatch(/^Nymånen kan ses/);
    expect(line(day(2027, 2, 7), best + 2 * 60_000)).toBeNull();
  });

  it('has its own time in Kiruna in winter, and nothing to say there in May', () => {
    expect(line(day(2027, 2, 7), 'morning', { coords: KIRUNA })).toMatch(/^Nymånen kan ses( med kikare)? i kväll, bäst omkring 15:5\d/);
    for (const d of [4, 5, 6, 7]) expect(line(day(2027, 5, d), 'afternoon', { coords: KIRUNA })).toBeNull();
  });

  it('is asked only before the three months people wait for', () => {
    // 9 January 2027 is the 30th of Rajab a day behind, and its crescent an easy one in Stockholm.
    expect(line(day(2027, 1, 9), 'afternoon', { hijriOffset: -1 })).toBeNull();
  });

  it('follows an offset, since the reader’s month then ends another day', () => {
    // One day ahead, 7 February is already 1 Ramaḍān: that month has begun.
    expect(line(day(2027, 2, 7), 'morning', { hijriOffset: 1 })).toBeNull();
  });

  it('searches the sky once a day, and never on the days that cannot need it', () => {
    const search = jest.spyOn(watch, 'hilalWatch');
    const at = day(2027, 3, 8) + HOUR;
    for (let minute = 0; minute < 5; minute++) line(day(2027, 3, 8), at + minute * 60_000, { coords: { ...MALMO } });
    expect(search).toHaveBeenCalledTimes(1);
    line(day(2027, 2, 20));
    line(day(2027, 1, 9));
    expect(search).toHaveBeenCalledTimes(1);
  });
});

describe('the night the clock changes', () => {
  const SPRING = 'I natt ställs klockan fram – i morgon är tiderna omkring en timme senare.';
  const AUTUMN = 'I natt ställs klockan tillbaka – i morgon är tiderna omkring en timme tidigare.';

  it('is told the afternoon before, in both directions', () => {
    expect(line(day(2027, 3, 27))).toBe(SPRING);
    expect(line(day(2027, 10, 30))).toBe(AUTUMN);
    expect(line(day(2027, 3, 27), 'morning')).toBeNull();
    expect(line(day(2027, 3, 27), 'browsed')).toBeNull();
    for (const at of [day(2027, 3, 26), day(2027, 3, 28), day(2027, 10, 29), day(2027, 10, 31)]) {
      expect(line(at) ?? '').not.toMatch(/klockan/);
    }
  });

  it('is true of the times it speaks about, as far north as Kiruna', () => {
    const clock = (t: Date) => (Number(t.getTime() - startOfZoneDay(t.getTime())) / 60_000);
    for (const coords of [MALMO, STOCKHOLM, KIRUNA]) {
      for (const [eve, sign] of [[day(2027, 3, 27), 1], [day(2027, 10, 30), -1]] as const) {
        const [a, b] = [eve, addZoneDays(eve, 1)].map((d) => computePrayerTimes(coords, zonePrayerDate(d), DEFAULT_SETTINGS));
        for (const key of ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const) {
          // Wall clock, so the transition's own hour is taken out of the second day's count.
          const moved = clock(b![key]) + sign * 60 - clock(a![key]);
          expect(Math.abs(moved * sign - 60)).toBeLessThan(12);
        }
      }
    }
  });

  it('follows the phone’s zone, and also a change that comes at midnight', () => {
    setDisplayZone('Europe/Istanbul');
    for (let i = 0; i < 365; i++) expect(line(addZoneDays(day(2027, 1, 1), i)) ?? '').not.toMatch(/klockan/);
    setDisplayZone('America/New_York');
    expect(line(day(2027, 3, 13))).toBe(SPRING);
    expect(line(day(2027, 11, 6))).toBe(AUTUMN);
    // Cairo changes at 00:00 on a Friday and back at 24:00 on a Thursday, so in October it is
    // the eve itself that has 25 hours.
    setDisplayZone('Africa/Cairo');
    expect(line(day(2027, 4, 29))).toBe(SPRING);
    expect(line(day(2027, 10, 28))).toBe(AUTUMN);
    expect(line(day(2027, 10, 27)) ?? '').not.toMatch(/klockan/);
  });
});

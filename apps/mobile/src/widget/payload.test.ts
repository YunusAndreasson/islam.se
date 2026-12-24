import { describe, expect, it } from '@jest/globals';

import { alertContent } from '@/lib/alert-copy';
import { getPlaces, namedPlace } from '@/lib/places/nearest';
import { formatHijri } from '@/lib/hijri';
import {
  computePrayerTimes, selectNextPrayer,
  formatTime,
  type LatLng,
  PRAYER_LABELS,
} from '@/lib/prayer-times';
import { DEFAULT_SETTINGS, type PrayerSettings } from '@/lib/settings/types';
import { addZoneDays, startOfZoneDay, zonePrayerDate } from '@/lib/zone-time';
import { oracleTimes } from '@/test-utils/prayer-oracle';
import { ARRIVAL_MS } from '@/lib/prayer-summary';
import { buildPayloadAt, widgetSolarDay } from './payload';

const STOCKHOLM: LatLng = { latitude: 59.3293, longitude: 18.0686 };
const KIRUNA: LatLng = { latitude: 67.8558, longitude: 20.2253 };
// A spring day where every Stockholm prayer is computable — a stable reference.
const SPRING_DAY = new Date(2026, 2, 20); // 20 Mar 2026
const SPRING_DAY_NEXT = new Date(2026, 2, 21);
// Midnight sun: north of the Arctic Circle in midsummer the sun never sets, so under
// the 'unresolved' polar rule sunrise/sunset/Fajr/Isha are Invalid Dates.
const MIDSUMMER = new Date(2026, 5, 21); // 21 Jun 2026

function settings(overrides: Partial<PrayerSettings> = {}): PrayerSettings {
  return { ...DEFAULT_SETTINGS, ...overrides };
}

describe('buildPayloadAt — next prayer & schedule', () => {
  // Independent reference: adhan invoked directly with DEFAULT_SETTINGS' parameters,
  // never through the code under test (see prayer-oracle.ts).
  const ref = oracleTimes(STOCKHOLM, SPRING_DAY);

  it('counts down to a previous day’s prayer that still lies ahead after midnight', () => {
    const coords = { latitude: 67.86, longitude: 20.23 };
    const now = Date.parse('2026-06-02T00:01:00+02:00');
    const payload = buildPayloadAt(coords, settings(), now, 'Kiruna');

    expect(payload.nextTime).toBe('00:15');
    expect(payload.nextIsTomorrow).toBe(false);
    // The table used to be the new day's, whose Maghrib is 00:28 the night after: the
    // headline and the table named two different times for one prayer.
    expect(payload.rows.find((row) => row.isNext)).toMatchObject({ key: 'maghrib', time: '00:15' });
    expect(payload.hero).toMatchObject({ title: 'Maghrib', time: '00:15', then: 'Därefter ʿIshāʾ 00:16' });
    expect(payload.note).toBe('Maghrib och ʿIshāʾ efter midnatt');
  });

  it('before Fajr, counts down to Fajr and lists the whole day', () => {
    const now = ref.fajr.getTime() - 60_000;
    const p = buildPayloadAt(STOCKHOLM, settings(), now, 'Göteborg');

    expect(p.location).toBe('Göteborg');
    expect(p.nextArabic).toBe(PRAYER_LABELS.fajr);
    // Displayed time matches the independent oracle, not the app's own re-render.
    expect(p.nextTime).toBe(formatTime(ref.fajr));
    expect(p.nextAtMs).toBe(ref.fajr.getTime());
    expect(p.nextIsTomorrow).toBe(false);

    // Six chronological rows incl. the sunrise marker, each time matching the oracle.
    expect(p.rows.map((r) => r.key)).toEqual(['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha']);
    for (const row of p.rows) expect(row.time).toBe(formatTime(ref[row.key]));
    expect(p.rows.find((r) => r.key === 'sunrise')?.isMarker).toBe(true);
    // Exactly one row is the "next" highlight, and it's Fajr.
    expect(p.rows.filter((r) => r.isNext).map((r) => r.key)).toEqual(['fajr']);
  });

  it('mid-afternoon, the next prayer is ʿAṣr', () => {
    const now = ref.dhuhr.getTime() + 60_000; // just after Ẓuhr
    const p = buildPayloadAt(STOCKHOLM, settings(), now, 'Stockholm');
    expect(p.nextArabic).toBe(PRAYER_LABELS.asr);
    expect(p.nextTime).toBe(formatTime(ref.asr));
    expect(p.rows.filter((r) => r.isNext).map((r) => r.key)).toEqual(['asr']);
  });

  // The widget used to label the end of Fajr as the next prayer.
  it('after Fajr, highlights Ẓuhr and keeps sunrise on the timetable', () => {
    const now = ref.fajr.getTime() + 60_000;
    const p = buildPayloadAt(STOCKHOLM, settings(), now, 'Stockholm');
    const next = p.rows.find((r) => r.isNext);

    expect(p.nextArabic).toBe(PRAYER_LABELS.dhuhr);
    expect(p.nextTime).toBe(formatTime(ref.dhuhr));
    expect(next?.key).toBe('dhuhr');
    expect(p.rows.find(r => r.key === 'sunrise')).toMatchObject({ isMarker: true, isNext: false });
  });

  it('ends the Fajr highlight at sunrise and reserves it for obligatory prayers', () => {
    const sunrise = ref.sunrise.getTime();
    expect(buildPayloadAt(STOCKHOLM, settings(), sunrise - 1, 'Stockholm')
      .rows.find(row => row.isCurrent)?.key).toBe('fajr');
    expect(buildPayloadAt(STOCKHOLM, settings(), sunrise, 'Stockholm')
      .rows.some(row => row.isCurrent)).toBe(false);
  });

  it('after Isha, rolls over to tomorrow’s Fajr and stops highlighting today', () => {
    const now = ref.isha.getTime() + 60_000;
    const tomorrow = oracleTimes(STOCKHOLM, SPRING_DAY_NEXT);
    const p = buildPayloadAt(STOCKHOLM, settings(), now, 'Stockholm');

    expect(p.nextIsTomorrow).toBe(true);
    expect(p.nextArabic).toBe(PRAYER_LABELS.fajr);
    expect(p.nextTime).toBe(formatTime(tomorrow.fajr));
    expect(p.nextAtMs).toBe(tomorrow.fajr.getTime());
    // ʿIshāʾ has just begun: today's table, with nothing left in it to call next.
    expect(p.hero).toMatchObject({ kind: 'arrived', title: PRAYER_LABELS.isha });
    expect(p.rows.some((r) => r.isNext)).toBe(false);
  });

  it('shows tomorrow’s times once ʿIshāʾ has had its ten minutes', () => {
    // Until midnight the table used to list five times that had all passed.
    const tomorrow = oracleTimes(STOCKHOLM, SPRING_DAY_NEXT);
    const p = buildPayloadAt(STOCKHOLM, settings(), ref.isha.getTime() + ARRIVAL_MS, 'Stockholm');
    for (const row of p.rows) expect(row.time).toBe(formatTime(tomorrow[row.key]));
    expect(p.rows.filter((r) => r.isNext).map((r) => r.key)).toEqual(['fajr']);
    expect(p.rows.some((r) => r.isCurrent)).toBe(false);
    expect(p.hero).toMatchObject({ kind: 'next', label: 'I morgon', day: 'i morgon', title: 'Fajr' });
    // Named by the headline already.
    expect(p.tomorrowFajr).toBeUndefined();
    // At midnight it is simply today's.
    const midnight = buildPayloadAt(STOCKHOLM, settings(), startOfZoneDay(tomorrow.fajr.getTime()), 'Stockholm');
    expect(midnight.rows).toEqual(p.rows);
    expect(midnight.hero?.label).toBeUndefined();
  });

  it('refuses a next-day Fajr that falls BEFORE the instant it would count down from', () => {
    // `nextAtMs` drives a live relative countdown in the widget and the Live Activity, so an
    // instant in the past does not merely read oddly — it counts UPWARDS until the next
    // timeline entry replaces it. And "tomorrow's Fajr" is not automatically ahead: under the
    // middle-of-the-night rule far north, Fajr sits at the middle of the night, which around
    // the equinox lands just before midnight. At Treriksröset the Fajr belonging to 28 March
    // falls at 23:59 on the 27th. This path had its own copy of the rollover and so was left
    // behind when the map dock's copy learned to range-check; it now shares selectNextPrayer.
    const TRERIKSROSET: LatLng = { latitude: 69.0601, longitude: 20.5486 };
    const s = settings({ highLatitudeRule: 'middleOfTheNight' });
    const nextFajr = computePrayerTimes(TRERIKSROSET, new Date(2026, 2, 28), s).fajr.getTime();
    const now = new Date(2026, 2, 28, 0, 0, 0).getTime();
    // Guard the guard: if adhan stops placing it before midnight this asserts nothing.
    expect(nextFajr).toBeLessThan(now);

    const p = buildPayloadAt(TRERIKSROSET, s, now, 'Treriksröset');
    expect(p.nextAtMs).not.toBe(nextFajr);
    if (p.nextAtMs !== null) expect(p.nextAtMs).toBeGreaterThanOrEqual(now);
  });

  it('threads the Hijri offset into the displayed date', () => {
    const now = ref.dhuhr.getTime();
    const base = buildPayloadAt(STOCKHOLM, settings({ hijriOffset: 0 }), now, 'Stockholm');
    const shifted = buildPayloadAt(STOCKHOLM, settings({ hijriOffset: 1 }), now, 'Stockholm');
    // The Hijri label is derived from the STOCKHOLM calendar day (zonePrayerDate),
    // not the device-local day of the raw instant — formatHijri reads local date fields,
    // so passing `new Date(now)` made the Hijri line follow the phone's time zone while
    // the Gregorian line stayed pinned to Stockholm; the two could disagree by a day on
    // a travelling device.
    expect(base.hijri).toBe(formatHijri(zonePrayerDate(now), 0));
    // A non-zero offset must actually move the rendered Hijri date.
    expect(shifted.hijri).not.toBe(base.hijri);
  });
});

it('samples a 23-hour solar day across Swedish daylight saving time', () => {
  const at = Date.parse('2026-03-29T10:00:00Z');
  const start = startOfZoneDay(at);
  const solar = widgetSolarDay(STOCKHOLM, start);
  expect(solar.endMs).toBe(addZoneDays(start, 1));
  expect(solar.endMs - start).toBe(23 * 3_600_000);
  expect(solar.altitudes).toHaveLength(25);
  expect(solar.altitudes[0]).toBeLessThan(0);
  expect(Math.max(...solar.altitudes)).toBeGreaterThan(30);
  expect(buildPayloadAt(STOCKHOLM, settings(), at, 'Stockholm').solar?.progress)
    .toBeCloseTo((at - start) / (solar.endMs - start));
});

describe('buildPayloadAt — polar edge (midnight sun, unresolved)', () => {
  it('renders unresolved slots as "—" and never invents a next prayer', () => {
    // Pick an instant after the last computable slot (ʿAṣr) so today's finite slots
    // are all past; with 'unresolved' there is no Isha and no tomorrow Fajr either.
    const polar = settings({ polarCircleResolution: 'unresolved' });
    const today = computePrayerTimes(KIRUNA, MIDSUMMER, polar);
    expect(Number.isNaN(today.fajr.getTime())).toBe(true); // sanity: midnight sun
    // ʿAṣr is Invalid here as well, so an instant taken from it was NaN: the test ran on
    // »NaN Muḥarram NaN« and passed. Ẓuhr is the one time there is.
    expect(Number.isNaN(today.asr.getTime())).toBe(true);
    const now = today.dhuhr.getTime() + 60 * 60_000;

    const p = buildPayloadAt(KIRUNA, polar, now, 'Kiruna');

    // The unresolvable slots show the honest em dash, not a fabricated time.
    expect(p.rows.find((r) => r.key === 'fajr')?.time).toBe('–');
    expect(p.rows.find((r) => r.key === 'isha')?.time).toBe('–');
    // The next time that exists is tomorrow's Ẓuhr, and nothing is known to follow it.
    expect(p.hero).toEqual({ kind: 'next', label: 'I morgon', day: 'i morgon', title: 'Ẓuhr',
      time: p.nextTime, atMs: p.nextAtMs });
    expect(p.tomorrowFajr).toBeUndefined();
    expect(p.maghribToday).toEqual([]);
  });

  it('does not call Ẓuhr current when no later time is known', () => {
    const polar = settings({ polarCircleResolution: 'unresolved' });
    const today = computePrayerTimes(KIRUNA, MIDSUMMER, polar);
    const p = buildPayloadAt(KIRUNA, polar, today.dhuhr.getTime() + 5 * 60_000, 'Kiruna');
    expect(p.hero).toMatchObject({ kind: 'arrived', title: 'Ẓuhr' });
    expect(p.rows.some((r) => r.isCurrent)).toBe(false);
  });

  it('has no headline when nothing at all can be resolved', () => {
    const nothing = (() => ({ fajr: new Date(NaN), sunrise: new Date(NaN), dhuhr: new Date(NaN),
      asr: new Date(NaN), maghrib: new Date(NaN), isha: new Date(NaN) })) as unknown as Parameters<typeof buildPayloadAt>[4];
    const p = buildPayloadAt(KIRUNA, settings(), MIDSUMMER.getTime(), 'Kiruna', nothing);
    expect(p.hero).toBeUndefined();
    expect(p).toMatchObject({ nextArabic: '', nextTime: '–', nextAtMs: null, nextIsTomorrow: false });
  });
});

// A next-prayer search limited to today's schedule missed an adjusted Fajr before midnight.
it('agrees with the map at Kiruna just before the next prayer date’s Fajr', () => {
  const at = Date.parse('2026-06-12T23:57:00+02:00');
  const city = namedPlace(getPlaces().find(p => p.name === 'Kiruna')!);
  const prefs = settings({ adjustments: { ...DEFAULT_SETTINGS.adjustments, fajr: -60, isha: 60 } });
  const day = (offset: number) => computePrayerTimes(city, zonePrayerDate(at, offset), prefs);
  const next = selectNextPrayer(day(0), day(1), at, day(-1));
  expect(next?.key).toBe('fajr');
  const payload = buildPayloadAt(city, prefs, at, 'Kiruna');
  const tomorrow = startOfZoneDay(at + 3_600_000);
  const dawn = day(2).fajr;
  expect(payload.tomorrowFajr).toBe(startOfZoneDay(dawn.getTime()) === tomorrow ? formatTime(dawn) : undefined);
  expect(payload).toMatchObject({ nextAtMs: next?.at, nextTime: '23:58', nextIsTomorrow: false });
  // The table is the schedule that Fajr opens, and says why its first time is this evening's.
  expect(payload.rows.find(row => row.isNext)).toMatchObject({ key: 'fajr', time: '23:58' });
  expect(payload.note).toContain('Fajr före midnatt');
});

describe('the headline every surface shares', () => {
  const at = (iso: string, coords = STOCKHOLM, over: Partial<PrayerSettings> = {}) =>
    buildPayloadAt(coords, settings(over), Date.parse(iso), 'Stockholm');

  it.each([
    // Stockholm, 23 December 2026: Fajr 06:11, sunrise 08:37, 11:52, 12:47, 14:56, 17:23.
    ['05:30', 'next', undefined, 'Fajr', '06:11', 'Slutar 08:37'],
    ['06:12', 'arrived', 'Dags för', 'Fajr', '06:11', 'Slutar 08:37'],
    ['06:30', 'fajrEnd', undefined, 'Fajr slutar', '08:37', 'Därefter Ẓuhr 11:52'],
    ['09:00', 'next', undefined, 'Ẓuhr', '11:52', 'Därefter ʿAṣr 12:47'],
    ['14:57', 'arrived', 'Dags för', 'Maghrib', '14:56', 'Därefter ʿIshāʾ 17:23'],
    ['16:00', 'next', undefined, 'ʿIshāʾ', '17:23', 'Därefter Fajr 06:11'],
    ['17:40', 'next', 'I morgon', 'Fajr', '06:11', 'Slutar 08:38'],
  ])('at %s leads with %s', (clock, kind, label, title, time, then) => {
    const { hero } = at(`2026-12-23T${clock}:00+01:00`);
    expect(hero).toMatchObject({ kind, title, time, then });
    expect(hero?.label).toBe(label);
    expect(hero?.atMs === undefined).toBe(kind === 'arrived');
  });

  it('says a prayer has begun in the words of its alert, for ten minutes', () => {
    const { maghrib } = oracleTimes(STOCKHOLM, SPRING_DAY);
    const hero = (ms: number) => buildPayloadAt(STOCKHOLM, settings(), maghrib.getTime() + ms, 'Stockholm').hero!;
    expect(`${hero(0).label} ${hero(0).title}`).toBe(alertContent('maghrib', maghrib, 0).title);
    expect(hero(ARRIVAL_MS - 1).kind).toBe('arrived');
    expect(hero(ARRIVAL_MS)).toMatchObject({ kind: 'next', title: 'ʿIshāʾ' });
  });

  it('lets the next prayer lead when two begin minutes apart', () => {
    // Kiruna, 21 June: Maghrib 00:06, ʿIshāʾ 00:11.
    expect(at('2026-06-21T00:07:00+02:00', KIRUNA).hero).toMatchObject({ kind: 'next', title: 'ʿIshāʾ', time: '00:11' });
    expect(at('2026-06-21T00:12:00+02:00', KIRUNA).hero).toMatchObject({ kind: 'arrived', title: 'ʿIshāʾ' });
  });

  it('puts an earlier prayer before the end of the Fajr it overlaps', () => {
    const over = { adjustments: { ...DEFAULT_SETTINGS.adjustments, fajr: -60, isha: 60 } };
    const p = at('2026-06-13T00:21:00+02:00', { latitude: 67.86, longitude: 20.23 }, over);
    expect(p.hero).toMatchObject({ kind: 'next', title: 'Maghrib', time: '00:22', then: 'Därefter slutar Fajr 00:55' });
  });

  it.each([
    // Ramaḍān 1448 runs from 8 February to 9 March 2027 in the app's calendar.
    ['the evening before', '2027-02-07T20:00', 0, 'I morgon · Fastan börjar'],
    ['the first afternoon', '2027-02-08T16:00', 0, 'Fastan bryts'],
    ['a midday', '2027-02-10T09:00', 0, undefined],
    ['the last afternoon', '2027-03-09T16:00', 0, 'Fastan bryts'],
    ['the last evening', '2027-03-09T20:00', 0, 'I morgon'],
    ['the evening before, a day later by the reader’s own adjustment', '2027-02-07T20:00', -1, 'I morgon'],
  ])('names the fast on %s', (_, when, hijriOffset, label) => {
    expect(at(`${when}:00+01:00`, STOCKHOLM, { hijriOffset }).hero?.label).toBe(label);
  });

  it('keeps arrival and the end of Fajr free of the fast', () => {
    expect(at('2027-02-08T16:31:00+01:00').hero?.label).toBe('Dags för');
    expect(at('2027-02-08T06:30:00+01:00').hero).toMatchObject({ kind: 'fajrEnd', title: 'Fajr slutar' });
    expect(at('2027-02-08T06:30:00+01:00').hero?.label).toBeUndefined();
  });

  it('lists today’s own Maghrib for Siri, not the next night’s', () => {
    const kiruna = { latitude: 67.86, longitude: 20.23 };
    // The row says 00:28, which is the night after. Siri used to read the row.
    expect(at('2026-06-02T00:01:00+02:00', kiruna).maghribToday).toEqual(['00:15']);
    expect(at('2026-06-03T12:00:00+02:00', kiruna).maghribToday).toEqual(['00:28', '23:59']);
    expect(at('2026-12-23T12:00:00+01:00').maghribToday).toEqual(['14:56']);
  });

  it('counts across the spring clock change', () => {
    const p = at('2026-03-28T21:30:00+01:00');
    expect(p.hero).toMatchObject({ label: 'I morgon', title: 'Fajr', time: p.nextTime });
    expect(p.rows.find(row => row.key === 'fajr')?.time).toBe(p.nextTime);
    expect(startOfZoneDay(p.hero!.atMs!)).toBe(Date.parse('2026-03-29T00:00:00+01:00'));
  });
});

import { describe, expect, it } from '@jest/globals';
import { computePrayerTimes } from './prayer-times';
import { DEFAULT_SETTINGS } from './settings/types';
import { activeFajrEnd, ARRIVAL_MS, cityComparison, keepsHeadline, latestSlot, placeInSentence, prayerCountdown, prayerDayLabel } from './prayer-summary';

it('keeps hours and minutes together and omits zero units', () => {
  expect(prayerCountdown(65 * 60_000).text).toBe('om 1 tim 5 min');
  expect(prayerCountdown(60 * 60_000).text).toBe('om 1 tim');
  expect(prayerCountdown(60_000).text).toBe('om 1 min');
  expect(prayerCountdown(1).text).toBe('om mindre än 1 min');
  expect(prayerCountdown(0).text).toBe('nu');
});

it.each([
  ['2026-03-29T00:00:00+01:00', '2026-03-30T00:00:00+02:00'],
  ['2026-10-25T00:00:00+02:00', '2026-10-26T00:00:00+01:00'],
])('changes the relative day at local midnight after %s', (today, tomorrow) => {
  const midnight = Date.parse(tomorrow);
  expect(prayerDayLabel(midnight - 1, Date.parse(today))).toBeNull();
  expect(prayerDayLabel(midnight, Date.parse(today))).toBe('i morgon');
});

const stockholm = { latitude: 59.3293, longitude: 18.0686 };
const day = (date: number) => computePrayerTimes(stockholm, new Date(2026, 3, date), DEFAULT_SETTINGS);

it('uses the adjusted Fajr window up to but excluding sunrise', () => {
  const today = computePrayerTimes(stockholm, new Date(2026, 3, 10), {
    ...DEFAULT_SETTINGS, adjustments: { ...DEFAULT_SETTINGS.adjustments, fajr: 5, sunrise: -3 },
  });
  const windowAt = (now: number) => activeFajrEnd(now, [day(9), today, day(11)]);
  expect(windowAt(today.fajr.getTime() - 1)).toBeNull();
  expect(windowAt(today.fajr.getTime())).toEqual({ key: 'sunrise', at: today.sunrise.getTime(), nextDay: false });
  expect(windowAt(today.sunrise.getTime())).toBeNull();
  today.sunrise.setTime(NaN);
  expect(windowAt(today.fajr.getTime())).toBeNull();
});

it('matches northern Fajr and sunrise across midnight on the same timetable', () => {
  const tomorrow = day(11);
  const midnight = new Date(2026, 3, 11).getTime();
  tomorrow.fajr.setTime(midnight - 120000);
  tomorrow.sunrise.setTime(midnight + 120000);
  expect(activeFajrEnd(midnight - 1, [day(9), day(10), tomorrow])?.nextDay).toBe(true);
  expect(activeFajrEnd(midnight, [day(10), tomorrow, day(12)])?.at).toBe(midnight + 120000);
});

it('compares the same event, omitting negligible and unavailable differences', () => {
  const home = day(10);
  const event = { key: 'maghrib' as const, nextDay: false, at: home.maghrib.getTime() };
  const compare = (minutes: number) => cityComparison({ ...event, at: event.at + minutes * 60000 }, home, 'Stockholm');
  expect(compare(14)).toBe('Maghrib 14 min senare än i Stockholm');
  expect(compare(-2)).toBe('Maghrib 2 min tidigare än i Stockholm');
  expect(compare(157)).toBe('Maghrib 2 tim 37 min senare än i Stockholm');
  expect(compare(-60)).toBe('Maghrib 1 tim tidigare än i Stockholm');
  expect(compare(1)).toBeUndefined();
  home.maghrib.setTime(NaN);
  expect(compare(7)).toBeUndefined();
});

it.each([
  ['Malmö', 'i Malmö', 'från Malmö'],
  ['Stockholm (standard)', 'i Stockholm', 'från Stockholm'],
  ['Din plats', 'där du är', 'härifrån'],
])('puts »%s« into a sentence', (label, at, from) => {
  expect(placeInSentence(label)).toEqual({ at, from });
});

describe('the prayer that has just begun', () => {
  const days: Parameters<typeof latestSlot>[1] = [day(9), day(10), day(11)];

  it('is the last slot to begin, whichever timetable it is on', () => {
    const { fajr, asr } = days[1];
    expect(latestSlot(asr.getTime() - 1, days)).toMatchObject({ key: 'dhuhr' });
    expect(latestSlot(asr.getTime(), days)).toEqual({ key: 'asr', at: asr.getTime(), nextDay: false });
    expect(latestSlot(fajr.getTime() - 1, days)).toMatchObject({ key: 'isha', previousDay: true });
    expect(latestSlot(days[2].fajr.getTime(), days)).toMatchObject({ key: 'fajr', nextDay: true });
    expect(latestSlot(0, days)).toBeNull();
  });

  it('keeps the headline for ten minutes, unless another is close behind', () => {
    const maghrib = { key: 'maghrib', at: 1_000_000 } as const;
    const isha = { at: maghrib.at + 2 * ARRIVAL_MS };
    expect(keepsHeadline(maghrib, maghrib.at - 1, isha)).toBe(false);
    expect(keepsHeadline(maghrib, maghrib.at, isha)).toBe(true);
    expect(keepsHeadline(maghrib, maghrib.at + ARRIVAL_MS - 1, null)).toBe(true);
    expect(keepsHeadline(maghrib, maghrib.at + ARRIVAL_MS, isha)).toBe(false);
    expect(keepsHeadline(maghrib, maghrib.at, { at: isha.at - 1 })).toBe(false);
    expect(keepsHeadline({ ...maghrib, key: 'sunrise' }, maghrib.at, isha)).toBe(false);
  });
});

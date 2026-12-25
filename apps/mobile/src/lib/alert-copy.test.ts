import { expect, it } from '@jest/globals';

import { type Days, whatFollows } from './alert-copy';
import { computePrayerTimes, formatTime, type LatLng } from './prayer-times';
import { DEFAULT_SETTINGS, type ObligatoryPrayerKey } from './settings/types';

const STOCKHOLM = { latitude: 59.3293, longitude: 18.0686 };
const KIRUNA = { latitude: 67.8558, longitude: 20.2253 };

/** The line under one prayer's alert, and the timetable it was read from. */
function follows(place: LatLng, y: number, mo: number, d: number, key: ObligatoryPrayerKey) {
  const days = [-1, 0, 1].map((step) => computePrayerTimes(place, new Date(y, mo - 1, d + step, 12), DEFAULT_SETTINGS)) as Days;
  return { line: whatFollows(key, days[1][key], days), day: days[1], next: days[2] };
}

it('names the next prayer, or for Fajr its end, in the words of the widget', () => {
  const at = (key: ObligatoryPrayerKey) => follows(STOCKHOLM, 2026, 12, 23, key);
  const { day, next } = at('fajr');
  expect(at('fajr').line).toBe(`slutar ${formatTime(day.sunrise)}`);
  expect(at('dhuhr').line).toBe(`därefter ʿAṣr ${formatTime(day.asr)}`);
  expect(at('asr').line).toBe(`därefter Maghrib ${formatTime(day.maghrib)}`);
  expect(at('maghrib').line).toBe(`därefter ʿIshāʾ ${formatTime(day.isha)}`);
  // Said as a time that comes, not as an end of ʿIshāʾ: the schools differ.
  expect(at('isha').line).toBe(`därefter Fajr ${formatTime(next.fajr)}`);
});

it('skips a slot without a time, and follows ʿIshāʾ past midnight in the far north', () => {
  const days = [7, 8, 9].map((d) => computePrayerTimes(KIRUNA, new Date(2027, 0, d, 12), DEFAULT_SETTINGS)) as Days;
  days[1].asr = new Date(NaN);
  expect(whatFollows('dhuhr', days[1].dhuhr, days)).toBe(`därefter Maghrib ${formatTime(days[1].maghrib)}`);
  const summer = follows(KIRUNA, 2026, 6, 15, 'maghrib');
  expect(summer.line).toBe(`därefter ʿIshāʾ ${formatTime(summer.day.isha)}`);
});

it('says nothing when nothing else has a time', () => {
  const none = new Date(NaN);
  const only = { fajr: none, sunrise: none, asr: none, maghrib: none, isha: none };
  const days = [23, 24, 25].map((d) => ({ ...only, dhuhr: new Date(2026, 11, d, 11, 52) })) as unknown as Days;
  expect(whatFollows('dhuhr', days[1].dhuhr, days)).toBeNull();
});

import { expect, it } from '@jest/globals';
import { computePrayerTimes } from './prayer-times';
import { adjacentPrayer, prayerDateKey } from './prayer-preview';
import { DEFAULT_SETTINGS } from './settings/types';

it('resolves the display date at midnight', () => {
  const now = Date.parse('2026-03-28T23:05:00Z');
  expect(prayerDateKey(now)).toBe('2026-03-29');
});

it('steps strictly in time, skipping markers and missing times across overlapping schedules', () => {
  const schedule = (day: number) => computePrayerTimes(
    { latitude: 59.33, longitude: 18.06 }, new Date(2026, 2, day), DEFAULT_SETTINGS,
  );
  const days: Parameters<typeof adjacentPrayer>[0] = [schedule(28), schedule(29), schedule(30)];
  const today = days[1];
  expect(adjacentPrayer(days, today.fajr.getTime(), 1)?.key).toBe('dhuhr');
  expect(adjacentPrayer(days, today.dhuhr.getTime(), -1)?.key).toBe('fajr');
  expect(adjacentPrayer(days, today.fajr.getTime(), -1)?.at).toBe(days[0].isha.getTime());
  expect(adjacentPrayer(days, today.isha.getTime(), 1)?.at).toBe(days[2].fajr.getTime());
  today.isha.setTime(NaN);
  expect(adjacentPrayer(days, today.maghrib.getTime(), 1)?.key).toBe('fajr');
  expect(adjacentPrayer(days, today.maghrib.getTime(), 1)?.scheduleOffset).toBe(1);
  expect(adjacentPrayer(days, days[0].fajr.getTime(), -1)).toBeUndefined();
});

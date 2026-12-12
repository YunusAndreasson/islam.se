import { expect, it } from '@jest/globals';
import { prayerCountdown, prayerDayLabel } from './prayer-summary';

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

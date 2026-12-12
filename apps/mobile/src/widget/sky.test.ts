import { expect, it } from '@jest/globals';
import { DEFAULT_SETTINGS } from '@/lib/settings/types';
import { wcagContrast } from '@/test-utils/contrast';
import { skies, skyAt } from './sky';
import { buildTimeline } from './timeline';

it('keeps every text colour legible at both ends of all sky gradients', () => {
  for (const sky of skies) {
    for (const scheme of ['light', 'dark'] as const) {
      const inks = scheme === 'light' ? ['#191821', '#403743', '#633b13'] : ['#fff5e3', '#e5dfdf', '#ffda92'];
      for (const ink of inks) {
        for (const stop of sky[scheme].slice(0, 2)) expect(wcagContrast(ink, stop)).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
});

it('distinguishes rising and setting light at the same altitude', () => {
  expect(skyAt(0, true).label).toBe('Soluppgång');
  expect(skyAt(0, false).label).toBe('Solnedgång');
  expect(skyAt(-6, true).label).toBe('Gryning');
  expect(skyAt(-6, false).label).toBe('Skymning');
});

it.each([
  ['Malmö', 55.61, 13.00], ['Stockholm', 59.33, 18.07], ['Kiruna', 67.86, 20.23],
] as const)('preserves every schedule entry in %s in summer and winter', (name, latitude, longitude) => {
  for (const month of [5, 11]) {
    const now = Date.UTC(2026, month, 21);
    const coords = { latitude, longitude };
    const full = buildTimeline(coords, DEFAULT_SETTINGS, name, now);
    const required = buildTimeline(coords, DEFAULT_SETTINGS, name, now, false);
    const dates = new Set(full.map(entry => entry.date.getTime()));
    for (const { date } of required) expect(dates.has(date.getTime())).toBe(true);
    expect(JSON.stringify(full).length).toBeLessThan(256 * 1024);
    if (name === 'Kiruna' && month === 5) expect(full.every(entry => entry.props.sky?.label !== 'Natt')).toBe(true);
  }
});

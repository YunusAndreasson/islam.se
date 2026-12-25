// The wash's edges against the lines themselves. The report behind this: the red stood ahead of
// Maghrib's line, the gold ran on past Shurūq's, and the night's blue had nothing to do with
// ʿIshāʾ's. The colours are read from the same lattice now, and this holds them to the lines.
import { describe, expect, it } from '@jest/globals';

import { washColorAt } from '@/components/map/skia/washColor';
import { DEFAULT_SETTINGS, type PrayerSettings } from '@/lib/settings/types';
import { startOfZoneDay, zoneDayLength } from '@/lib/zone-time';
import { buildLines } from './field';
import { gridForDay } from './grid-cache';
import { washStopsLight } from './palette';
import { solarParams, sunPositionFrom } from './sun';
import { dayPart, EDGE_NODES, edgesAt, edgesForPlace, plainTwilight, twilightFor } from './twilight';

const HOUR = 3_600_000;
const day = (y: number, m: number, d: number) => startOfZoneDay(Date.UTC(y, m - 1, d, 12));
const DATES = [
  ['winter', day(2026, 12, 25)], ['equinox', day(2026, 3, 20)], ['May', day(2026, 5, 10)],
  ['late May', day(2026, 5, 28)], ['midsummer', day(2026, 6, 21)], ['August', day(2026, 8, 12)],
] as const;
const SETTINGS: [string, PrayerSettings][] = [
  ['the default method', DEFAULT_SETTINGS],
  ['Muslim World League', { ...DEFAULT_SETTINGS, calculationMethod: 'MuslimWorldLeague' }],
  ['the reader’s own minutes', { ...DEFAULT_SETTINGS, adjustments: { ...DEFAULT_SETTINGS.adjustments, maghrib: 10, sunrise: -5, isha: 15 } }],
];

describe.each(SETTINGS)('the wash and the lines, with %s', (_, settings) => {
  it.each(DATES)('turn at the same place (%s)', (_name, start) => {
    const length = zoneDayLength(start);
    const grid = gridForDay(start, settings);
    const { declRad, eotMin } = solarParams(new Date(start + length / 2));
    const EDGE = { maghrib: 0, isha: 1, sunrise: 2, fajr: 3 } as const;
    // The last stretch before the boundary is left out: the lines melt away over it.
    const end = Math.min(68, (grid.ends!.polar ?? 90) - 0.85);
    let worst = 0, checked = 0;
    for (let h = 0.25; h < 24; h += 0.75) {
      const now = start + h * HOUR;
      const twilight = twilightFor(grid, start, length, now);
      for (const { properties: { prayer }, geometry } of buildLines(grid, now, undefined, ['fajr', 'sunrise', 'maghrib', 'isha']).lines.features) {
        for (const [lon, lat] of geometry.coordinates.flat() as [number, number][]) {
          if (lon < 5 || lon > 32 || lat < 55 || lat > end) continue;
          const { altDeg } = sunPositionFrom(lat, lon, (now / 60_000) % 1440, declRad, eotMin);
          const off = Math.abs(-altDeg - edgesAt(twilight, lat)[EDGE[prayer as keyof typeof EDGE]]);
          worst = Math.max(worst, off);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
    // Degrees of the sun. A tenth is 2–4 dp on the opening map, a few more in midsummer.
    expect(worst).toBeLessThan(0.25);
  });
});

it('gives the cards and the slider the map’s own edges, before there is a map', () => {
  for (const [, start] of DATES) {
    const length = zoneDayLength(start);
    const grid = gridForDay(start, DEFAULT_SETTINGS);
    for (const hour of [1, 12, 23]) {
      const map = twilightFor(grid, start, length, start + hour * HOUR);
      for (const lat of [55.6, 59.33, 63.8, 65.6, 67.86]) {
        const here = edgesForPlace(lat, start, length, dayPart(hour * HOUR), DEFAULT_SETTINGS);
        edgesAt(map, lat).forEach((edge, i) => expect(Math.abs(edge - here[i]!)).toBeLessThan(0.35));
      }
    }
  }
});

it('keeps a night for the polar night, and none for the midnight sun', () => {
  const winter = day(2026, 12, 21), summer = day(2026, 6, 21);
  const [, isha] = edgesForPlace(69, winter, zoneDayLength(winter), 'day', DEFAULT_SETTINGS);
  expect(isha).toBeGreaterThan(8);
  const edges = edgesForPlace(69, summer, zoneDayLength(summer), 'day', DEFAULT_SETTINGS);
  expect(edges).toEqual([0.833, 0.833, 0.833, 0.833]);
  // The sun never gets that low there, so the map stays clear all night.
  const { declRad } = solarParams(new Date(summer + 12 * HOUR));
  const lowest = 90 - 69 - (declRad * 180) / Math.PI;
  expect(washColorAt(-lowest, 180, washStopsLight, edges)[3]).toBe(0);
});

it('has the night’s colour by the middle of the night when ʿIshāʾ waits longer than that', () => {
  const june = day(2026, 6, 21);
  const late: PrayerSettings = { ...DEFAULT_SETTINGS, calculationMethod: 'UmmAlQura', adjustments: { ...DEFAULT_SETTINGS.adjustments, isha: 60 } };
  const [maghrib, isha] = edgesForPlace(62, june, zoneDayLength(june), 'day', late);
  expect(isha).toBeGreaterThan(maghrib);
  expect(isha).toBeLessThanOrEqual(90 - 62 - 23.4 + 0.1);
});

it('is one object for one part of one day, so the shader’s uniforms are not rebuilt by the clock', () => {
  const start = day(2026, 9, 1), length = zoneDayLength(start);
  const grid = gridForDay(start, DEFAULT_SETTINGS);
  const noon = twilightFor(grid, start, length, start + 12 * HOUR);
  expect(twilightFor(grid, start, length, start + 13 * HOUR)).toBe(noon);
  expect(noon.edges).toHaveLength(EDGE_NODES * 4);
  expect(noon.edges.every(Number.isFinite)).toBe(true);
  expect(plainTwilight(new Date(start)).edges).toHaveLength(EDGE_NODES * 4);
});

// The two ends of the year on the map, and the stroke of midnight: where a prayer line stops,
// what it does on the way there, and what happens to it when the day under it changes.
import { describe, expect, it } from '@jest/globals';

import { computePrayerTimes, PRAYER_ORDER, type PrayerKey } from '@/lib/prayer-times';
import { DEFAULT_SETTINGS, type PrayerSettings } from '@/lib/settings/types';
import { addZoneDays, startOfZoneDay, zonePrayerDate } from '@/lib/zone-time';
import { buildLines } from './field';
import { gridForDay, lineGridSettings } from './grid-cache';

const HOUR = 3_600_000;
const day = (y: number, m: number, d: number) => startOfZoneDay(Date.UTC(y, m - 1, d, 12));
const HANAFI: PrayerSettings = { ...DEFAULT_SETTINGS, madhab: 'hanafi' };
const BARE = lineGridSettings(DEFAULT_SETTINGS);

function pieces(dayStart: number, now: number, prayer: PrayerKey, settings = DEFAULT_SETTINGS): [number, number][][] {
  const { lines } = buildLines(gridForDay(dayStart, settings), now, undefined, [prayer]);
  return lines.features.flatMap((f) => f.geometry.coordinates as [number, number][][]);
}

describe('ʿAṣr in the dark of the year', () => {
  // It used to bend into an S across Lapland, throw a hook, or leave loose pieces over Norway:
  // with the sun a degree or two up at noon, adhan's search for ʿAṣr lands anywhere.
  it.each([
    ['midwinter', day(2026, 12, 21), DEFAULT_SETTINGS], ['Christmas', day(2026, 12, 25), HANAFI],
    ['mid January', day(2027, 1, 16), DEFAULT_SETTINGS], ['early February', day(2027, 2, 3), HANAFI],
    ['mid November', day(2026, 11, 14), DEFAULT_SETTINGS],
  ])('is one line that never turns back (%s)', (_, start, settings) => {
    let seen = 0;
    for (let h = 9; h <= 17; h += 0.25) {
      const lines = pieces(start, start + h * HOUR, 'asr', settings);
      expect(lines.length).toBeLessThanOrEqual(1);
      for (const line of lines) {
        seen++;
        // From its northern end southwards, and always on towards the east: earlier the farther north.
        for (let i = 1; i < line.length; i++) {
          expect(line[i]![1]).toBeLessThan(line[i - 1]![1] + 1e-6);
          if (line[i]![1] > 50) expect(line[i]![0]).toBeGreaterThan(line[i - 1]![0] - 1e-3);
        }
      }
    }
    expect(seen).toBeGreaterThan(5);
  });

  it('is still drawn to the top of Sweden outside those weeks', () => {
    const start = day(2026, 3, 20);
    const north = pieces(start, computePrayerTimes({ latitude: 68, longitude: 20 }, zonePrayerDate(start), DEFAULT_SETTINGS).asr.getTime(), 'asr')
      .flat().map(([, lat]) => lat);
    expect(Math.max(...north)).toBeGreaterThan(72);
  });
});

it('carries ʿAṣr on through the land of the midnight sun', () => {
  // It stopped dead at the boundary, as if the afternoon ended there.
  for (const start of [day(2026, 5, 28), day(2026, 6, 21), day(2026, 7, 10)]) {
    const grid = gridForDay(start, DEFAULT_SETTINGS);
    expect(grid.ends!.polar).toBeLessThan(69);
    const at = computePrayerTimes({ latitude: 60, longitude: 18 }, zonePrayerDate(start), DEFAULT_SETTINGS).asr.getTime();
    const lines = pieces(start, at, 'asr');
    expect(lines).toHaveLength(1);
    const [north] = lines[0]!;
    expect(north![1]).toBeGreaterThan(75);
    // Smooth where it crosses: no step from one side to the other.
    const near = lines[0]!.filter(([, lat]) => Math.abs(lat - grid.ends!.polar!) < 1.5);
    for (let i = 1; i < near.length; i++) expect(Math.abs(near[i]![0] - near[i - 1]![0])).toBeLessThan(1);
  }
});

it('leaves the schedule of a place without a night as it was', () => {
  const kiruna = { latitude: 67.86, longitude: 20.23 };
  const times = computePrayerTimes(kiruna, zonePrayerDate(day(2026, 6, 21)), BARE);
  expect(Number.isNaN(times.asr.getTime())).toBe(true);
});

describe('the lines that end at the polar boundary', () => {
  it.each([['midnight sun', day(2026, 6, 10)], ['polar night', day(2026, 12, 21)]])('reach it (%s)', (_, start) => {
    // A row short of it is over ten degrees of longitude missing: the lines arrive nearly flat.
    const { polar } = gridForDay(start, DEFAULT_SETTINGS).ends!;
    for (const prayer of ['maghrib', 'sunrise'] as const) {
      let north = 0;
      for (let h = -3; h < 27; h += 0.25) {
        for (const line of pieces(start, start + h * HOUR, prayer)) for (const [, lat] of line) north = Math.max(north, lat);
      }
      expect(polar! - north).toBeGreaterThan(-0.02);
      expect(polar! - north).toBeLessThan(0.02);
    }
  });

  it('take ʿIshāʾ to where it meets Maghrib, not to the row before', () => {
    const { polar, night } = gridForDay(day(2026, 5, 28), DEFAULT_SETTINGS).ends!;
    expect(night!).toBeLessThan(polar!);
    const t = (latitude: number) => computePrayerTimes({ latitude, longitude: 17 }, zonePrayerDate(day(2026, 5, 28)), BARE);
    const last = t(night! - 0.005);
    expect(last.isha.getTime() - last.maghrib.getTime()).toBeLessThan(90_000);
    expect(Number.isNaN(t(night! + 0.01).isha.getTime())).toBe(true);
  });

  it('draw nothing in the polar night, where a reader’s times come from farther south', () => {
    const start = day(2026, 12, 21);
    const { polar } = gridForDay(start, DEFAULT_SETTINGS).ends!;
    for (let h = 0; h < 24; h += 0.5) {
      for (const prayer of ['fajr', 'isha'] as const) {
        for (const [, lat] of pieces(start, start + h * HOUR, prayer).flat()) expect(lat).toBeLessThan(polar! + 0.02);
      }
    }
  });
});

describe('midnight', () => {
  // The lattice under the map is replaced at 00:00. In May and July the lines crossing Sweden
  // then are the evening's, and they jumped by 15 dp, up to 59 in the north.
  const DP_PER_DEGREE = 26;
  const farthest = (from: [number, number][][], to: [number, number][][]) => {
    let worst = 0;
    for (const [lon, lat] of from.flat()) {
      if (lon < 8 || lon > 28 || lat < 55 || lat > 66) continue;
      let nearest = Infinity;
      for (const line of to) {
        for (let i = 1; i < line.length; i++) {
          const [ax, ay] = line[i - 1]!, [bx, by] = line[i]!;
          const k = 1 / Math.cos((lat * Math.PI) / 180), dx = bx - ax, dy = (by - ay) * k;
          const t = Math.max(0, Math.min(1, ((lon - ax) * dx + (lat - ay) * k * dy) / (dx * dx + dy * dy || 1)));
          nearest = Math.min(nearest, Math.hypot(ax + t * dx - lon, (ay - lat) * k + t * dy));
        }
      }
      worst = Math.max(worst, nearest);
    }
    return worst * DP_PER_DEGREE;
  };

  it.each([[2026, 5, 17], [2026, 5, 24], [2026, 7, 14], [2026, 7, 24], [2026, 9, 20]])('moves no line over Sweden (%d-%d-%d)', (y, m, d) => {
    const before = day(y, m, d), after = addZoneDays(before, 1);
    let compared = 0;
    for (const prayer of PRAYER_ORDER) {
      const a = pieces(before, after - 1000, prayer), b = pieces(after, after + 1000, prayer);
      if (a.flat().some(([lon, lat]) => lon > 8 && lon < 28 && lat > 55 && lat < 66)) compared++;
      expect(farthest(a, b)).toBeLessThan(2.5);
    }
    if (d === 24) expect(compared).toBeGreaterThan(0);
  });

  it('keeps the evening’s line at the evening’s time after it', () => {
    // 01:00 on the 24th of July: west of Norway it is still the 23rd's Maghrib that is beginning.
    const start = day(2026, 7, 24), now = start + HOUR;
    const line = pieces(start, now, 'maghrib').flat().filter(([lon, lat]) => lat > 58 && lat < 65 && lon > -20 && lon < 12);
    expect(line.length).toBeGreaterThan(5);
    for (const [longitude, latitude] of line) {
      const at = computePrayerTimes({ latitude, longitude }, zonePrayerDate(start, -1), BARE).maghrib.getTime();
      // Under 5 dp. Taken as today's time a day earlier, it was off by two to four minutes.
      expect(Math.abs(at - now)).toBeLessThan(45_000);
    }
  });
});

import { describe, expect, it } from '@jest/globals';

import { startOfZoneDay } from '../zone-time';
import { SKY_TRACK_STOPS } from './palette';
import { skyTrack } from './sky-track';

const STOCKHOLM = { latitude: 59.3293, longitude: 18.0686 };
const KIRUNA = { latitude: 67.8558, longitude: 20.2253 };
const DAY = 86_400_000;
const even = (track: number) => track;
const midwinter = startOfZoneDay(Date.parse('2026-12-24T12:00:00+01:00'));
const midsummer = startOfZoneDay(Date.parse('2026-06-24T12:00:00+02:00'));

const rgb = (color: string) => color.match(/\d+/g)!.map(Number) as [number, number, number];
/** How far a colour is from full daylight. */
const dark = (color: string, scheme: 'light' | 'dark' = 'light') => {
  const [r, g, b] = rgb(color);
  const [dr, dg, db] = SKY_TRACK_STOPS[scheme].DAY;
  return Math.hypot(r - dr, g - dg, b - db);
};
const at = (stops: ReturnType<typeof skyTrack>, hour: number) => stops[Math.round((hour / 24) * (stops.length - 1))]!.color;

describe('skyTrack', () => {
  it.each(['light', 'dark'] as const)('covers the whole track with solid colours in %s', (scheme) => {
    const stops = skyTrack(scheme, STOCKHOLM, midwinter, DAY, even);
    const positions = stops.map((stop) => Number.parseFloat(stop.positions[0]));
    expect(positions[0]).toBe(0);
    expect(positions.at(-1)).toBe(100);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    for (const { color } of stops) {
      expect(color).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
      for (const channel of rgb(color)) expect(channel).toBeLessThanOrEqual(255);
    }
  });

  it('is night at both ends, day at noon, and warm where the sun goes down', () => {
    const stops = skyTrack('light', STOCKHOLM, midwinter, DAY, even);
    expect(dark(at(stops, 12))).toBeLessThan(20);
    expect(dark(at(stops, 1))).toBeGreaterThan(100);
    expect(dark(at(stops, 23))).toBeGreaterThan(100);
    const [r, , b] = rgb(at(stops, 15));
    expect(r).toBeGreaterThan(b);
  });

  it('knows the place: Kiruna has no day at Christmas and no night at midsummer', () => {
    const winter = skyTrack('light', KIRUNA, midwinter, DAY, even);
    const summer = skyTrack('light', KIRUNA, midsummer, DAY, even);
    expect(dark(at(winter, 11))).toBeGreaterThan(40);
    expect(dark(at(summer, 1))).toBeLessThan(dark(at(winter, 1)));
  });

  it('reads the hour off the slider\'s own axis', () => {
    const noon = skyTrack('light', STOCKHOLM, midwinter, DAY, () => 0.5);
    expect(new Set(noon.map((stop) => stop.color)).size).toBe(1);
    expect(dark(noon[0]!.color)).toBeLessThan(20);
  });
});

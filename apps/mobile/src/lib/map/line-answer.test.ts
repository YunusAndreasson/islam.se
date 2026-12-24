import { describe, expect, it } from '@jest/globals';

import { haversineKm, lonLatOf } from '@/lib/coordinates';
import { computePrayerTimes, type PrayerKey } from '@/lib/prayer-times';
import { DEFAULT_SETTINGS } from '@/lib/settings/types';
import { buildGrid, buildLines } from '@/lib/solar/field';
import { lineAnswer, type LineAnswerInput, pointOnLine, timeNearest } from './line-answer';
import { contourDistanceKm } from './line-geometry';

const clock = (time: string) => new Date(`2026-02-10T${time}+01:00`);
const AT = '15:24:00';
const VASTERAS = { name: 'Västerås', km: 6 };

type Overrides = Partial<Omit<LineAnswerInput, 'reader' | 'at'>> & { at?: string; reader?: Partial<LineAnswerInput['reader']> };

/** Göteborg's Maghrib is 14 minutes away, and the dock is on another prayer. */
function raw({ at = AT, reader, ...rest }: Overrides = {}): string {
  return lineAnswer({
    prayer: 'maghrib', at: clock(at).getTime(), live: true, isDockPrayer: false, near: VASTERAS, ...rest,
    reader: { name: 'Göteborg', time: clock('15:38:00'), reached: true, km: 131.4, ...reader },
  });
}
/** With the non-breaking spaces as plain ones; they have a test of their own. */
const answer = (overrides?: Overrides) => raw(overrides).replaceAll('\u00a0', ' ');

const PASSED = { time: clock('15:12:00') };
const GOTEBORG = { name: 'Göteborg', km: 9 };

describe('a line that is on its way to the reader, or has passed', () => {
  it('says when it arrives', () => {
    expect(answer()).toBe('Maghrib börjar nu vid Västerås. Linjen når Göteborg om 14 min, 15:38.');
    expect(answer({ at: '13:33:00' })).toBe('Maghrib börjar nu vid Västerås. Linjen når Göteborg om 2 tim 5 min, 15:38.');
    expect(answer({ at: '15:37:30' })).toBe('Maghrib börjar nu vid Västerås. Linjen når Göteborg om mindre än 1 min, 15:38.');
  });

  it('says when it passed', () => {
    expect(answer({ reader: PASSED })).toBe('Maghrib börjar nu vid Västerås. Linjen passerade Göteborg för 12 min sedan, 15:12.');
    // Times are not always whole minutes: with rounding off, a new minute can start seconds later.
    expect(answer({ reader: { time: clock('15:23:40') } })).toBe('Maghrib börjar nu vid Västerås. Linjen passerade Göteborg för mindre än 1 min sedan, 15:23.');
  });

  it('counts from nothing in a preview', () => {
    expect(answer({ live: false })).toBe('Maghrib börjar kl. 15:24 vid Västerås. Linjen når Göteborg 15:38.');
    expect(answer({ live: false, reader: PASSED })).toBe('Maghrib börjar kl. 15:24 vid Västerås. Linjen passerade Göteborg 15:12.');
  });

  it('calls the device position »din plats«', () => {
    expect(answer({ reader: { name: null } })).toBe('Maghrib börjar nu vid Västerås. Linjen når din plats om 14 min, 15:38.');
    expect(answer({ reader: { name: null, ...PASSED } })).toBe('Maghrib börjar nu vid Västerås. Linjen passerade din plats för 12 min sedan, 15:12.');
  });
});

describe('the prayer the dock is already counting down to', () => {
  it('gives the distance instead of the time', () => {
    expect(answer({ isDockPrayer: true })).toBe('Maghrib börjar nu vid Västerås. Linjen är 130 km från Göteborg.');
    expect(answer({ isDockPrayer: true, reader: { name: null } })).toBe('Maghrib börjar nu vid Västerås. Linjen är 130 km från din plats.');
    // The dock keeps a prayer in its headline for some minutes after it began.
    expect(answer({ isDockPrayer: true, reader: PASSED })).toBe('Maghrib börjar nu vid Västerås. Linjen är 130 km från Göteborg.');
    expect(answer({ isDockPrayer: true, live: false })).toBe('Maghrib börjar kl. 15:24 vid Västerås. Linjen är då 130 km från Göteborg.');
  });

  it.each([
    [0.4, 'mindre än 1 km'], [1, '1 km'], [12.4, '12 km'], [99.6, '100 km'], [104, '100 km'], [106, '110 km'], [1234, '1 230 km'],
  ])('writes %d km as »%s«', (km, text) => {
    expect(answer({ isDockPrayer: true, reader: { km } })).toBe(`Maghrib börjar nu vid Västerås. Linjen är ${text} från Göteborg.`);
  });
});

describe('sunrise', () => {
  it('is the sun rising, not a prayer beginning', () => {
    expect(answer({ prayer: 'sunrise' })).toMatch(/^Solen går upp nu vid Västerås\. Linjen når/);
    expect(answer({ prayer: 'sunrise', live: false })).toMatch(/^Solen går upp kl\. 15:24 vid Västerås\. Linjen når/);
    expect(answer({ prayer: 'sunrise', near: GOTEBORG, reader: PASSED })).toBe('Solen gick upp i Göteborg för 12 min sedan, 15:12.');
  });
});

describe('what is left out', () => {
  it('names no town more than 25 km away', () => {
    expect(answer({ near: { name: 'Kärdla', km: 25 } })).toMatch(/^Maghrib börjar nu vid Kärdla\./);
    for (const near of [{ name: 'Kärdla', km: 25.1 }, null]) {
      expect(answer({ near })).toBe('Maghrib börjar nu längs linjen. Linjen når Göteborg om 14 min, 15:38.');
    }
  });

  it('claims no arrival for a line that does not reach the reader', () => {
    const reader = { name: 'Kiruna', reached: false, time: clock('14:48:00') };
    expect(answer({ reader })).toBe('Maghrib börjar nu vid Västerås. I Kiruna: 14:48.');
    expect(answer({ reader: { ...reader, name: null } })).toBe('Maghrib börjar nu vid Västerås. Där du är: 14:48.');
    expect(answer({ reader, live: false })).toBe('Maghrib börjar kl. 15:24 vid Västerås. I Kiruna: 14:48.');
  });

  it.each([null, new Date(NaN)])('says nothing about the reader without a time (%p)', (time) => {
    expect(answer({ reader: { time } })).toBe('Maghrib börjar nu vid Västerås.');
    expect(answer({ reader: { time }, near: null, live: false })).toBe('Maghrib börjar kl. 15:24 längs linjen.');
  });
});

describe('when both sentences would be about the same place or minute', () => {
  it('names the reader’s own town once', () => {
    expect(answer({ near: GOTEBORG })).toBe('Maghrib börjar i Göteborg om 14 min, 15:38.');
    expect(answer({ near: GOTEBORG, reader: PASSED })).toBe('Maghrib började i Göteborg för 12 min sedan, 15:12.');
    expect(answer({ near: GOTEBORG, live: false })).toBe('Maghrib börjar kl. 15:38 i Göteborg.');
    expect(answer({ near: GOTEBORG, live: false, reader: PASSED })).toBe('Maghrib börjar kl. 15:12 i Göteborg.');
  });

  it('does not say it begins now in a town where the dock still counts down', () => {
    const own = { near: GOTEBORG, isDockPrayer: true, reader: { km: 12.4 } };
    expect(answer(own)).toBe('Maghrib börjar nu längs linjen, 12 km från Göteborg.');
    expect(answer({ ...own, live: false })).toBe('Maghrib börjar kl. 15:24 längs linjen, 12 km från Göteborg.');
  });

  it.each([true, false])('gives a shared minute once (dock prayer: %p)', (isDockPrayer) => {
    const here = { isDockPrayer, at: '15:38:20' };
    expect(answer(here)).toBe('Maghrib börjar nu vid Västerås och i Göteborg.');
    expect(answer({ ...here, reader: { name: null } })).toBe('Maghrib börjar nu vid Västerås och där du är.');
    expect(answer({ ...here, near: GOTEBORG })).toBe('Maghrib börjar nu i Göteborg.');
    expect(answer({ ...here, near: null })).toBe('Maghrib börjar nu i Göteborg.');
    expect(answer({ ...here, live: false })).toBe('Maghrib börjar kl. 15:38 vid Västerås och i Göteborg.');
  });
});

it('keeps every number on the same row as its unit', () => {
  expect(raw({ at: '13:33:00' })).toContain('om 2\u00a0tim 5\u00a0min, 15:38');
  expect(raw({ at: '15:37:30' })).toContain('mindre än 1\u00a0min');
  expect(raw({ reader: PASSED })).toContain('för 12\u00a0min sedan');
  expect(raw({ live: false })).toContain('kl.\u00a015:24');
  expect(raw({ isDockPrayer: true })).toContain('130\u00a0km');
  expect(raw({ isDockPrayer: true, reader: { km: 0.4 } })).toContain('mindre än 1\u00a0km');
});

describe('timeNearest', () => {
  const isha = [clock('00:25:00'), new Date('2026-02-11T00:22:00+01:00'), new Date('2026-02-12T00:19:00+01:00')];

  it('finds the timetable a line after midnight belongs to', () => {
    expect(timeNearest(isha, clock('00:40:00').getTime())).toBe(isha[0]);
    expect(timeNearest(isha, clock('23:40:00').getTime())).toBe(isha[1]);
  });

  it('skips days without the prayer, and never borrows one from another day', () => {
    expect(timeNearest([new Date(NaN), clock('15:00:00')], clock(AT).getTime())).toEqual(clock('15:00:00'));
    expect(timeNearest([clock('00:10:00'), new Date(NaN)], clock(AT).getTime())).toBeNull();
    expect(timeNearest([], clock(AT).getTime())).toBeNull();
  });
});

describe('pointOnLine', () => {
  it('drops the tap onto the nearest stretch, and stays between the ends', () => {
    const line: [number, number][] = [[14, 58], [14, 60], [14, 60], [16, 62]];
    expect(pointOnLine(line, [15, 59])).toEqual([14, 59]);
    expect(pointOnLine(line, [14, 50])).toEqual([14, 58]);
    expect(pointOnLine(line, [17, 65])).toEqual([16, 62]);
  });

  it('measures in kilometres, not degrees', () => {
    // At 60° N a degree east is half a degree north: the foot of the perpendicular shows it.
    const foot = pointOnLine([[14, 59], [16, 61]], [16, 59]);
    expect(foot[0]).toBeCloseTo(14.4, 1);
  });
});

// The claim itself, against the real field: the prayer does begin, at the map's instant, at
// the point of the line the answer names a town for, and the line does pass the reader's town
// at the reader's own time.
it.each<PrayerKey>(['dhuhr', 'maghrib', 'isha'])('is true of the %s line as it is drawn', (prayer) => {
  const day = new Date(2026, 1, 10);
  const goteborg = { latitude: 57.70716, longitude: 11.96679 };
  const grid = buildGrid(day, DEFAULT_SETTINGS);
  const time = computePrayerTimes(goteborg, day, DEFAULT_SETTINGS)[prayer].getTime();
  const at = time - 14 * 60_000;
  const lines = (instant: number) => buildLines(grid, instant, undefined, [prayer]).lines.features.flatMap(f => f.geometry.coordinates);

  // A finger some 40 km beside the line.
  const line = lines(at).reduce((a, b) => (b.length > a.length ? b : a));
  const drawn = line.reduce((a, b) => (Math.abs(b[1]! - 59.6) < Math.abs(a[1]! - 59.6) ? b : a));
  const tap: [number, number] = [drawn[0]! + 0.7, drawn[1]!];
  const [longitude, latitude] = pointOnLine(line, tap);
  expect(haversineKm(latitude, longitude, tap[1], tap[0])).toBeLessThanOrEqual(40);
  const there = computePrayerTimes({ latitude, longitude }, day, DEFAULT_SETTINGS)[prayer].getTime();
  expect(Math.abs(there - at)).toBeLessThanOrEqual(90_000);

  expect(contourDistanceKm(lines(time), lonLatOf(goteborg))).toBeLessThanOrEqual(20);
});

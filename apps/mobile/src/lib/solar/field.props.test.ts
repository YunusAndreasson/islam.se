// The indexed contour against the plain one. buildLines draws every prayer line through
// contourAt, which visits only the cells that can carry a line at this instant; the
// reference fills the whole field and walks every cell. They must return the SAME segments
// in the SAME order — chaining, smoothing and the pill's placement all read that order.
//
// THE RISK THIS PINS: an index that misses a cell drops a piece of a prayer line with no
// error anywhere (a gap, or a pill on the wrong stretch). Wrap-around instants are where
// that would hide: just after midnight, and longitudes whose calendar date is not the
// lattice's, where a cell's corners sit on different days.
import { describe, expect, it } from '@jest/globals';
import * as fc from 'fast-check';

import { PRAYER_ORDER } from '@/lib/prayer-times';
import { DEFAULT_SETTINGS } from '@/lib/settings/types';
import { buildGrid, contourAt, contourByFullScan, type SolarGrid } from './field';
import { lineGridSettings } from './grid-cache';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// Built once per suite: the default (graded) lattice on three telling dates, and a coarse
// eastern lattice whose local dates run a day ahead of its UTC one.
const GRIDS: { name: string; grid: SolarGrid; day: number }[] = [
  { name: 'midsummer', day: Date.UTC(2026, 5, 21) },
  { name: 'midwinter', day: Date.UTC(2026, 11, 21) },
  { name: 'equinox', day: Date.UTC(2026, 2, 20) },
].map(({ name, day }) => ({ name, day, grid: buildGrid(new Date(day + 12 * HOUR), DEFAULT_SETTINGS) }));
GRIDS.push({
  name: 'far east',
  day: Date.UTC(2026, 9, 1),
  grid: buildGrid(new Date(Date.UTC(2026, 9, 1, 12)), DEFAULT_SETTINGS, {
    bounds: [100, 20, 179, 66],
    latStep: 3,
    lonStep: 3,
  }),
});

// The lattice the map draws from: rows of its own at the lines' ends, and the neighbouring days'
// times for the hours when the line on the map is yesterday's or tomorrow's. In May that hour is
// every hour after midnight, and the days are minutes apart, so the index must reach for them.
for (const [name, day] of [['May', Date.UTC(2026, 4, 20)], ['January', Date.UTC(2027, 0, 16)]] as const) {
  GRIDS.push({ name: `the map's own, ${name}`, day, grid: buildGrid(new Date(day + 12 * HOUR), lineGridSettings(DEFAULT_SETTINGS), { trim: true }) });
}

describe('contourAt', () => {
  for (const { name, grid, day } of GRIDS) {
    it(`returns the full scan's segments, in order, at any instant (${name})`, async () => {
      await fc.assert(
        fc.property(
          // The viewed day and a few hours either side: past midnight both ways.
          fc.double({ min: day - 3 * HOUR, max: day + DAY + 3 * HOUR, noNaN: true }),
          fc.constantFrom(...PRAYER_ORDER),
          (now, prayer) => {
            expect(contourAt(grid, prayer, now)).toEqual(contourByFullScan(grid, prayer, now));
          },
        ),
        { numRuns: 60 },
      );
    });
  }

  it('agrees where a cell starts and stops carrying the line, to the fraction of a ms', () => {
    // The index keeps whole milliseconds; the times between two computed columns are not.
    for (const { grid } of GRIDS) {
      for (const prayer of PRAYER_ORDER) {
        // The south, where every prayer has a time all year.
        const row = grid.pt[5]!;
        const time = row[(row.length >> 1) + 1]![prayer];
        expect(time).not.toBeNaN();
        for (const off of [-HOUR, -0.5, HOUR]) {
          expect(contourAt(grid, prayer, time + off)).toEqual(contourByFullScan(grid, prayer, time + off));
        }
      }
    }
  });

  it('draws the lines it should: a real day has crossings for every prayer', () => {
    // Guards the property above from passing vacuously on empty output.
    const { grid, day } = GRIDS[2]!;
    for (const prayer of PRAYER_ORDER) {
      const seen = Array.from({ length: 48 }, (_, k) => contourAt(grid, prayer, day + k * 0.5 * HOUR).length);
      expect(Math.max(...seen)).toBeGreaterThan(0);
    }
  });
});

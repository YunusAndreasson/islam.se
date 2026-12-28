import { describe, expect, it } from '@jest/globals';
import * as fc from 'fast-check';

import { computePrayerTimes } from '@/lib/prayer-times';
import { DEFAULT_SETTINGS } from '@/lib/settings/types';
import { buildLines } from '@/lib/solar/field';
import { gridForDay } from '@/lib/solar/grid-cache';

import { appendProjected, contourDistanceKm, CULL_MARGIN_PX, driftedCamera, lineGeometry, lineNearView, MAX_DRIFT_MS, solarDrift } from './line-geometry';
import { distanceToLine } from './line-hit';
import { visibleLineLabel } from './visible-line-label';
import { type Camera, project, worldSize } from './projection';

/** Records a sink's calls as screen-space polylines (a moveTo starts a new one). */
function recorder() {
  const runs: [number, number][][] = [];
  return {
    runs,
    sink: {
      moveTo: (x: number, y: number) => runs.push([[x, y]]),
      lineTo: (x: number, y: number) => runs[runs.length - 1]!.push([x, y]),
    },
  };
}

const SWEDEN: Camera = { lon: 17, lat: 62, zoom: 4, width: 400, height: 800 };

describe('lineGeometry', () => {
  it('carries each polyline in Mercator, relative-origin bounds and the build instant', () => {
    const g = lineGeometry([[[12, 56], [18, 59], [22, 66]]], 1_000);
    expect(g.merc).toHaveLength(1);
    expect(g.merc[0]).toHaveLength(6);
    expect(g.originX).toBe(g.merc[0]![0]);
    expect(g.originY).toBe(g.merc[0]![1]);
    // The farthest vertex is the last one here; the bound must not under-report it.
    const last = Math.hypot(g.merc[0]![4]! - g.originX, g.merc[0]![5]! - g.originY);
    expect(g.radius).toBeCloseTo(last, 12);
    expect(g.builtAt).toBe(1_000);
  });
});

describe('solarDrift', () => {
  it('moves a line west at one world per mean solar day', () => {
    expect(solarDrift(1_000 + 43_200_000 / 1_000, 1_000, false)).toBeCloseTo(-0.0005, 12);
    expect(solarDrift(30_000, 0, false)).toBeCloseTo(-30_000 / 86_400_000, 15);
  });

  it('is zero in preview, before the build instant, and capped past the ceiling', () => {
    expect(solarDrift(60_000, 0, true)).toBe(0);
    expect(solarDrift(0, 60_000, false)).toBe(0);
    expect(solarDrift(10 * MAX_DRIFT_MS, 0, false)).toBe(-MAX_DRIFT_MS / 86_400_000);
  });
});

describe('appendProjected', () => {
  it('projects every vertex exactly as project() does, drift included, when not culling', () => {
    const g = lineGeometry([[[12, 56], [18, 59], [22, 66]]], 0);
    const drift = -0.0003;
    const { runs, sink } = recorder();
    appendProjected(sink, g.merc, SWEDEN, drift, 40, false);
    expect(runs).toHaveLength(1);
    const ws = worldSize(SWEDEN.zoom);
    [[12, 56], [18, 59], [22, 66]].forEach(([lon, lat], i) => {
      const p = project(lon!, lat!, SWEDEN);
      expect(runs[0]![i]![0]).toBeCloseTo(p.x + drift * ws, 9);
      expect(runs[0]![i]![1]).toBeCloseTo(p.y, 9);
    });
  });

  it('drops segments far outside the viewport and lifts the pen across them', () => {
    // Street zoom over Malmö: the line runs from Malmö up past Stockholm, nearly all of
    // it far off screen. Only the stretch near the camera should be drawn.
    const cam: Camera = { lon: 13, lat: 55.6, zoom: 12, width: 400, height: 800 };
    const line: [number, number][] = [];
    for (let i = 0; i <= 400; i++) line.push([13 + i * 0.01, 55.6 + i * 0.01]);
    const g = lineGeometry([line], 0);
    const all = recorder();
    appendProjected(all.sink, g.merc, cam, 0, 40, false);
    const culled = recorder();
    appendProjected(culled.sink, g.merc, cam, 0, 40, true);
    const total = (runs: [number, number][][]) => runs.reduce((n, r) => n + r.length, 0);
    expect(total(all.runs)).toBe(401);
    expect(total(culled.runs)).toBeLessThan(40);
    // Everything that was drawn is near the screen.
    for (const run of culled.runs) {
      for (const [x, y] of run) {
        expect(x).toBeGreaterThan(-400);
        expect(y).toBeLessThan(1_600);
      }
    }
  });

  it('keeps a long segment that crosses the screen even though both ends are off it', () => {
    const cam: Camera = { lon: 15, lat: 60, zoom: 14, width: 400, height: 800 };
    const g = lineGeometry([[[14.9, 60], [15.1, 60]]], 0);
    const { runs, sink } = recorder();
    appendProjected(sink, g.merc, cam, 0, 40, true);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toHaveLength(2);
  });

  it('culls nothing that could be seen: every drawn point set covers the visible stretch', async () => {
    // Property: for random lines and cameras, every segment that touches the viewport in
    // the full projection is also present in the culled one.
    const coord = fc.tuple(fc.double({ min: 5, max: 30, noNaN: true }), fc.double({ min: 54, max: 70, noNaN: true }));
    await fc.assert(
      fc.property(
        fc.array(coord, { minLength: 2, maxLength: 40 }),
        fc.double({ min: 3, max: 13, noNaN: true }),
        coord,
        (points, zoom, [lon, lat]) => {
          const cam: Camera = { lon, lat, zoom, width: 390, height: 844 };
          const g = lineGeometry([points], 0);
          const full = recorder();
          appendProjected(full.sink, g.merc, cam, 0, 0, false);
          const culled = recorder();
          appendProjected(culled.sink, g.merc, cam, 0, 40, true);
          const key = (a: [number, number], b: [number, number]) => `${a[0]},${a[1]}|${b[0]},${b[1]}`;
          const kept = new Set<string>();
          for (const run of culled.runs) for (let i = 1; i < run.length; i++) kept.add(key(run[i - 1]!, run[i]!));
          const pts = full.runs[0]!;
          for (let i = 1; i < pts.length; i++) {
            const a = pts[i - 1]!;
            const b = pts[i]!;
            const touches =
              Math.max(a[0], b[0]) >= 0 && Math.min(a[0], b[0]) <= cam.width &&
              Math.max(a[1], b[1]) >= 0 && Math.min(a[1], b[1]) <= cam.height;
            if (touches) expect(kept.has(key(a, b))).toBe(true);
          }
        },
      ),
    );
  });
});

describe('driftedCamera', () => {
  // THE BUG THIS PINS: only the Skia path applied the drift, so between live rebuilds the
  // pill and a tap's hit-test used the undrifted line. At z11, 45 s of drift is ~550 px, so
  // the pill sat off-screen from the line it named and a tap on the drawn line missed.
  it('projects undrifted geometry exactly onto the drifted path', async () => {
    await fc.assert(
      fc.property(
        fc.double({ min: 5, max: 30, noNaN: true }),
        fc.double({ min: 54, max: 69, noNaN: true }),
        fc.double({ min: 3, max: 13, noNaN: true }),
        fc.double({ min: -MAX_DRIFT_MS / 86_400_000, max: 0, noNaN: true }),
        (lon, lat, zoom, drift) => {
          const cam: Camera = { lon: 17, lat: 62, zoom, width: 400, height: 800 };
          const g = lineGeometry([[[lon, lat], [lon + 0.5, lat - 0.5]]], 0);
          const { runs, sink } = recorder();
          appendProjected(sink, g.merc, cam, drift, 0, false);
          const p = project(lon, lat, driftedCamera(cam, drift));
          // Sub-pixel at every zoom the map allows, against coordinates up to ~10⁶ px.
          expect(Math.abs(runs[0]![0]![0] - p.x)).toBeLessThan(1e-3);
          expect(Math.abs(runs[0]![0]![1] - p.y)).toBeLessThan(1e-9);
        },
      ),
    );
  });

  it('is the camera itself when nothing has drifted', () => {
    expect(driftedCamera(SWEDEN, 0)).toBe(SWEDEN);
  });
});

describe('indexed prayer lines', () => {
  it('matches full scans across block edges, disjoint paths, drift and partial final blocks', () => {
    for (const count of [32, 33, 34, 65, 66, 130, 513]) {
      const points: [number, number][] = Array.from({ length: count }, (_, i) =>
        [17 + Math.sin(i / 11), 62 + Math.cos(i / 7)]);
      const g = lineGeometry([[], points, points.slice(5).reverse()], 0);
      for (const zoom of [4, 8, 11, 14]) {
        const cam = { ...SWEDEN, zoom, lon: points[31]![0], lat: points[31]![1] };
        const anchor = { x: 180, y: 920 };
        for (const cull of [true, false]) {
          const full = recorder(), indexed = recorder();
          appendProjected(full.sink, g.merc, cam, -0.0001, 40, cull);
          appendProjected(indexed.sink, g.merc, cam, -0.0001, 40, cull, g.bounds);
          expect(indexed.runs).toEqual(full.runs);
        }
        expect(visibleLineLabel(anchor, g.merc, cam, 80, 140, g.bounds))
          .toEqual(visibleLineLabel(anchor, g.merc, cam, 80, 140));
        const distances = points.slice(1).map((point, i) => distanceToLine(anchor, [points[i]!, point], cam));
        expect(distanceToLine(anchor, points, cam)).toBeCloseTo(Math.min(...distances), 8);
      }
    }
  });
});

describe('the glide under a contour traced once', () => {
  it('shifts the line both ways around the instant it was traced for, unclamped', () => {
    const at = Date.UTC(2026, 11, 20, 14, 44);
    // Eight minutes before the prayer the line stands two degrees east of where it will be.
    expect(solarDrift(at - 8 * 60_000, at, true, true) * 360).toBeCloseTo(2, 6);
    expect(solarDrift(at, at, true, true)).toBeCloseTo(0, 12);
    expect(solarDrift(at + 8 * 60_000, at, true, true) * 360).toBeCloseTo(-2, 6);
  });

  it('leaves an exact preview and the live drift as they were', () => {
    const at = Date.UTC(2026, 11, 20, 14, 44);
    expect(solarDrift(at - 60_000, at, true)).toBe(0);
    expect(solarDrift(at - 60_000, at, false)).toBe(0);
    expect(solarDrift(at + 10 * MAX_DRIFT_MS, at, false)).toBe(solarDrift(at + MAX_DRIFT_MS, at, false));
  });
});

describe('how near a contour passes a town', () => {
  it('is zero on the line and the perpendicular distance beside it', () => {
    const line = [[[10, 60], [20, 60]]];
    expect(contourDistanceKm(line, [15, 60])).toBeCloseTo(0, 6);
    expect(contourDistanceKm(line, [15, 61])).toBeCloseTo(111.2, 1);
  });

  it('measures to the end of a line that stops short, not to its extension', () => {
    // One degree of longitude at 60° N is half a degree of latitude's length.
    expect(contourDistanceKm([[[10, 60], [20, 60]]], [22, 60])).toBeCloseTo(111.2, 0);
  });

  it('has no distance to no contour, and takes the nearest of several', () => {
    expect(contourDistanceKm([], [15, 60])).toBe(Infinity);
    expect(contourDistanceKm([[[10, 62], [20, 62]], [[10, 60.5], [20, 60.5]]], [15, 60])).toBeCloseTo(55.6, 1);
    expect(contourDistanceKm([[[15, 60.5]]], [15, 60])).toBeCloseTo(55.6, 1);
  });

  // The first run says "when the line reaches <town>" only where it does. On the winter
  // solstice the sun does not rise in Kiruna, and the lines of the prayers timed by it stop
  // far short of the town; in Stockholm every line passes through.
  it('tells a town the line reaches from one it stops short of', () => {
    const day = new Date('2026-12-20T00:00:00+01:00').getTime();
    const grid = gridForDay(day, DEFAULT_SETTINGS);
    const reach = (lon: number, lat: number, key: 'maghrib' | 'isha' | 'dhuhr') => {
      const at = computePrayerTimes({ latitude: lat, longitude: lon }, new Date(day + 12 * 3_600_000), DEFAULT_SETTINGS)[key].getTime();
      return contourDistanceKm(buildLines(grid, at, [lon, lat], [key]).lines.features.flatMap(f => f.geometry.coordinates), [lon, lat]);
    };
    expect(reach(18.07, 59.33, 'maghrib')).toBeLessThan(20);
    expect(reach(18.07, 59.33, 'isha')).toBeLessThan(20);
    expect(reach(20.23, 67.86, 'dhuhr')).toBeLessThan(20);
    expect(reach(20.23, 67.86, 'maghrib')).toBeGreaterThan(20);
    expect(reach(20.23, 67.86, 'isha')).toBeGreaterThan(20);
  });
});

describe('lineNearView', () => {
  const CITY: Camera = { lon: 18, lat: 59.3, zoom: 12, width: 400, height: 800 };
  const EDGE = 18 + (200 / worldSize(12)) * 360;
  const meridian = (lon: number) => [{ polylines: [[[lon, 50], [lon, 70]]] as [number, number][][] }];

  it('sees a line on its way in from the east, and not one that is minutes off or has left', () => {
    expect(lineNearView([], CITY)).toBe(false);
    expect(lineNearView(meridian(18), CITY)).toBe(true);
    // The sun carries a line 0.19° in the 45 s it may be drawn from one tracing.
    expect(lineNearView(meridian(EDGE + 0.1), CITY)).toBe(true);
    expect(lineNearView(meridian(EDGE + 0.2), CITY)).toBe(false);
    expect(lineNearView(meridian(36 - EDGE - 0.1), CITY)).toBe(false);
    // At street zoom one segment runs clean through the frame with both its ends outside.
    expect(lineNearView([{ polylines: [[[17, 59], [19, 59.6]]] }], { ...CITY, zoom: 16 })).toBe(true);
    // Its box covers the frame; the segments themselves pass either side of it.
    const around: [number, number][] = [[17, 59], [17, 60], [19, 60], [19, 59]];
    expect(lineNearView([{ polylines: [around] }], CITY)).toBe(false);
  });

  // A "no" slows the drawing clock down, so it must never be said of a line that is drawn:
  // the drawing itself is the judge, at every drift the line can have.
  it('never says no to a line some instant of its drift would draw', async () => {
    const vertex = fc.tuple(fc.double({ min: 16, max: 20, noNaN: true }), fc.double({ min: 58, max: 61, noNaN: true }));
    let drawn = 0;
    await fc.assert(
      fc.property(
        fc.array(vertex, { minLength: 2, maxLength: 90 }),
        fc.double({ min: 7, max: 15, noNaN: true }),
        fc.double({ min: 0, max: MAX_DRIFT_MS, noNaN: true }),
        (polyline, zoom, elapsed) => {
          const camera = { ...CITY, zoom };
          const { runs, sink } = recorder();
          appendProjected(sink, lineGeometry([polyline], 0).merc, camera, solarDrift(elapsed, 0, false), CULL_MARGIN_PX, true);
          if (runs.length === 0) return;
          drawn++;
          expect(lineNearView([{ polylines: [polyline] }], camera)).toBe(true);
        },
      ),
    );
    expect(drawn).toBeGreaterThan(20);
  });
});

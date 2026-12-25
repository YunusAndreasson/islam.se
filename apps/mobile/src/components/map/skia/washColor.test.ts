// Physical and colour invariants for the wash. washShader.test.ts renders
// the SkSL with CanvasKit to verify the two implementations stay in sync.
import { describe, expect, it } from '@jest/globals';
import * as fc from 'fast-check';

import { washStopsFor, washStopsLight } from '@/lib/solar/palette';
import { PLAIN_EDGES, type TwilightEdges } from '@/lib/solar/twilight';
import { washColorAt } from './washColor';

const NIGHT_A = washStopsLight.NIGHT[3];

describe('washColorAt — the depression-based twilight wash', () => {
  it('is fully transparent while the sun is up (incl. midnight sun), at any hour angle', () => {
    for (const ha of [-179, -90, 0, 90, 179]) {
      expect(washColorAt(0.5, ha)[3]).toBe(0); // a hair above the horizon → clear
      expect(washColorAt(10, ha)).toEqual(washStopsLight.DAY); // well up → untouched basemap
    }
  });

  it('saturates to the deep NIGHT veil by astronomical depth, never blacker', () => {
    // The headline the whole solar model exists for: a place that only reaches ~13° (Malmö,
    // late May) is already a deep luminous indigo but NOT maxed; by 14°+ the veil is the full
    // NIGHT alpha and the hue is clean indigo (blue dominant) — never pure black.
    const deep = washColorAt(-20, 175); // well past 14°, near solar midnight
    expect(deep[3]).toBeCloseTo(NIGHT_A, 5);

    // Late May, when the seventh of the night puts ʿIshāʾ at some 7° there.
    const malmo = washColorAt(-13, 178, washStopsLight, [2, 7, 1.8, 7]);
    expect(malmo[3]).toBeGreaterThan(NIGHT_A * 0.9); // all but at the veil
    expect(malmo[3]).toBeLessThan(NIGHT_A); // but never past it
    expect(malmo[2]).toBeGreaterThan(malmo[0]); // indigo, not black/grey: blue leads red
  });

  describe.each(['light', 'dark'] as const)('%s twilight', (scheme) => {
    const at = (alt: number, ha: number) => washColorAt(alt, ha, washStopsFor(scheme));

    it('never lightens the veil as the sun sinks, including the horizon band', () => {
      for (const ha of [-175, -90, 0, 90, 175]) {
        let prev = 0;
        for (let d = 0; d <= 15; d += 0.25) {
          const alpha = at(-d, ha)[3];
          expect(alpha).toBeGreaterThanOrEqual(prev - 1e-9);
          prev = alpha;
        }
      }
    });

    it('separates sunrise gold from sunset copper just below the horizon', () => {
      const morning = at(-1.2, -120);
      const evening = at(-1.2, 120);
      const dawn = at(-5, -120);
      expect(morning[0]).toBeGreaterThan(morning[1]);
      expect(morning[1]).toBeGreaterThan(evening[1]);
      expect(dawn[2]).toBeGreaterThan(dawn[0]);
      // Measure the visible red-blue difference after the fade toward clear.
      const warmth = ([r, , b, a]: typeof morning) => (r - b) * a;
      expect(warmth(morning)).toBeGreaterThan(15);
      expect(warmth(evening)).toBeGreaterThan(15);
      expect(warmth(at(-3, 120))).toBeGreaterThan(warmth(evening));
    });

    it('joins the two sides of solar midnight without a colour seam', () => {
      for (const alt of [-0.833, -3, -7, -13]) {
        const before = at(alt, 179.99);
        const after = at(alt, -179.99);
        before.forEach((value, i) => expect(Math.abs(value - after[i]!)).toBeLessThanOrEqual(i === 3 ? 0.001 : 1));
      }
    });
  });

  // THE POINT OF THE EDGES: a colour belongs to its line. Whatever moves the line (a method, a
  // rule for bright nights, the reader's own minutes) moves the colour as far.
  describe.each([
    ['a winter evening', [1.5, 17, 1.4, 18]],
    ['a May evening, ʿIshāʾ at a seventh of the night', [1.9, 6.8, 1.7, 6.6]],
    ['midsummer in the north, the four lines almost one', [1.1, 1.6, 1, 1.5]],
    ['a Maghrib moved to before sunset', [-1, 15, 0.8, 18]],
  ] as [string, TwilightEdges][])('with the lines of %s', (_, edges) => {
    const color = (d: number, ha: number) => washColorAt(-d, ha, washStopsLight, edges);

    it('is clear daylight up to the line, and its colour just past it', () => {
      for (const [line, ha] of [[edges[0], 110], [edges[2], -110]] as const) {
        expect(color(line - 0.15, ha)[3]).toBe(0);
        // At the line it has begun, and a third of a degree on it is there for anyone to see.
        expect(color(line, ha)[3]).toBeGreaterThan(0.03);
        expect(color(line + 0.35, ha)[3]).toBeGreaterThan(washStopsLight.DUSK_WARM[3] * 0.5);
      }
    });

    it('turns to night across ʿIshāʾ and Fajr, and not before', () => {
      const toNight = (d: number, ha: number) => {
        const [r] = color(d, ha);
        const from = (ha > 0 ? washStopsLight.DUSK_WARM : washStopsLight.DAWN_COOL)[0];
        return (from - r) / (from - washStopsLight.NIGHT[0]);
      };
      const evening = Math.max(edges[1], edges[0] + 0.3);
      expect(toNight(evening - 0.6, 110)).toBeLessThan(0.5);
      expect(toNight(evening + 0.9, 110)).toBeGreaterThan(0.97);
      expect(toNight(Math.max(edges[3], edges[2] + 0.3) + 0.9, -110)).toBeGreaterThan(0.9);
    });
  });

  it('takes the sky’s own edges when no lines are given', () => {
    expect(washColorAt(-6, 100)).toEqual(washColorAt(-6, 100, washStopsLight, PLAIN_EDGES));
  });

  it('is WARM at dusk and COOL at dawn for the same civil-twilight depression', () => {
    // ~5° down. Evening (ha > 0 → sun in the west) → terracotta, red leads blue. Morning
    // (ha < 0 → sun in the east) → cornflower, blue leads red. The handover is sin(ha): a
    // sign error on the longitude/hour-angle term would swap these.
    const dusk = washColorAt(-5, 140);
    const dawn = washColorAt(-5, -140);
    expect(dusk[0]).toBeGreaterThan(dusk[2]); // warm
    expect(dawn[2]).toBeGreaterThan(dawn[0]); // cool
  });
});

describe('washColorAt — bounded and finite (property)', () => {
  const alt = fc.double({ min: -40, max: 40, noNaN: true });
  const ha = fc.double({ min: -180, max: 180, noNaN: true });

  it('returns finite rgb in [0,255] and alpha in [0,1] for any sun position', async () => {
    await fc.assert(
      fc.property(alt, ha, (a, h) => {
        const c = washColorAt(a, h);
        for (const ch of [c[0], c[1], c[2]]) {
          expect(Number.isFinite(ch)).toBe(true);
          expect(ch).toBeGreaterThanOrEqual(0);
          expect(ch).toBeLessThanOrEqual(255);
        }
        expect(c[3]).toBeGreaterThanOrEqual(0);
        expect(c[3]).toBeLessThanOrEqual(1);
      }),
    );
  });

  it('is clear (alpha 0) for any hour angle whenever the sun is at or above the horizon', async () => {
    await fc.assert(
      fc.property(fc.double({ min: 0, max: 40, noNaN: true }), ha, (a, h) => {
        expect(washColorAt(a, h)[3]).toBe(0);
      }),
    );
  });
});

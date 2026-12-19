// Physical and colour invariants for the wash. washShader.test.ts renders
// the SkSL with CanvasKit to verify the two implementations stay in sync.
import { describe, expect, it } from '@jest/globals';
import * as fc from 'fast-check';

import { washStopsFor, washStopsLight } from '@/lib/solar/palette';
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

    const malmo = washColorAt(-13, 178);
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

    it('separates sunrise gold from sunset copper at the apparent horizon', () => {
      const morning = at(-0.833, -120);
      const evening = at(-0.833, 120);
      const dawn = at(-4, -120);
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

  it('is WARM at dusk and COOL at dawn for the same civil-twilight depression', () => {
    // ~3° down. Evening (ha > 0 → sun in the west) → terracotta, red leads blue. Morning
    // (ha < 0 → sun in the east) → cornflower, blue leads red. The handover is sin(ha): a
    // sign error on the longitude/hour-angle term would swap these.
    const dusk = washColorAt(-3, 140);
    const dawn = washColorAt(-3, -140);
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

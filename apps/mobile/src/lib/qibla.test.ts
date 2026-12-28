import { describe, expect, it } from '@jest/globals';

import { angleDelta } from './aim';
import {
  formatKm,
  greatCirclePoints,
  KAABA,
  qiblaBearing,
  qiblaBySun,
  qiblaDistanceKm,
} from './qibla';
import { at } from '@/test-utils/at';

const STOCKHOLM = { latitude: 59.3293, longitude: 18.0686 };

/** Initial compass bearing from p to q — the independent oracle the arc is checked
 *  against. Deliberately NOT reusing anything from qibla.ts: this is the textbook
 *  forward-azimuth formula, so if greatCirclePoints and qiblaBearing ever disagree,
 *  the test is a third opinion rather than an echo of one of them. */
function initialBearing(p: [number, number], q: [number, number]): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const [lon1, lat1] = [toRad(p[0]), toRad(p[1])];
  const [lon2, lat2] = [toRad(q[0]), toRad(q[1])];
  const dLon = lon2 - lon1;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

it('keeps the distance finite near the Kaaba’s antipode', () => {
  const distance = qiblaDistanceKm({ latitude: -21.422500419, longitude: -140.1738 });
  expect(distance).toBeCloseTo(20_015.114, 2);
});

describe('qiblaBearing', () => {
  it('points south-east from Sweden (toward Mecca)', () => {
    // Stockholm → ~148° (SE). A Swedish user faces roughly south-east for the qibla;
    // anything pointing north would be a sign the bearing math is inverted.
    const b = qiblaBearing({ latitude: 59.3293, longitude: 18.0686 });
    expect(b).toBeGreaterThan(120);
    expect(b).toBeLessThan(165);
  });
});

describe('qiblaDistanceKm', () => {
  it('is ~0 at the Kaaba itself', () => {
    expect(qiblaDistanceKm(KAABA)).toBeLessThan(1);
  });

  it('matches the known Stockholm→Mecca great-circle distance', () => {
    const d = qiblaDistanceKm({ latitude: 59.3293, longitude: 18.0686 });
    expect(d).toBeGreaterThan(4000);
    expect(d).toBeLessThan(4800);
  });
});

describe('greatCirclePoints', () => {
  it('returns exactly the requested number of samples', () => {
    expect(greatCirclePoints(STOCKHOLM, KAABA, 2)).toHaveLength(2);
    expect(greatCirclePoints(STOCKHOLM, KAABA, 96)).toHaveLength(96);
  });

  // Verbatim, not round-tripped through the vector maths — the arc has to start exactly
  // on the brass dot, and a sub-pixel gap at the head is visible at city zoom.
  it('starts and ends exactly on the given coordinates', () => {
    const pts = greatCirclePoints(STOCKHOLM, KAABA, 40);
    expect(pts[0]).toEqual([STOCKHOLM.longitude, STOCKHOLM.latitude]);
    expect(pts[39]).toEqual([KAABA.longitude, KAABA.latitude]);
  });

  // THE assertion that proves the arc actually points at Mecca rather than merely ending
  // there: its departure heading must be the bearing the compass sheet shows. If someone
  // replaced the slerp with a linear lon/lat interpolation this fails — that path also
  // ends at the Kaaba, but leaves Stockholm ~10° off the qibla.
  it('leaves the origin on the qibla bearing the compass reports', () => {
    const pts = greatCirclePoints(STOCKHOLM, KAABA, 96);
    expect(initialBearing(at(pts, 0, 'arc points'), at(pts, 1, 'arc points'))).toBeCloseTo(
      qiblaBearing(STOCKHOLM),
      1,
    );
  });

  // A great circle has ONE plane, so the forward azimuth measured toward the Kaaba from
  // any point on the path equals that point's own qibla bearing. Checking it along the
  // whole arc catches a path that starts right and then wanders.
  it('stays on the qibla bearing from every point along the way', () => {
    const pts = greatCirclePoints(STOCKHOLM, KAABA, 32);
    for (const [lon, lat] of pts.slice(0, -1)) {
      const expected = qiblaBearing({ latitude: lat, longitude: lon });
      expect(angleDelta(initialBearing([lon, lat], [KAABA.longitude, KAABA.latitude]), expected))
        .toBeLessThan(0.5);
    }
  });

  // The great circle bows POLEWARD of a naive lon/lat interpolation — that curve is the
  // whole feature, and pinning it stops a "simplification" to linear interpolation from
  // slipping past the endpoint tests above (a lerp hits both ends exactly too).
  it('bows north of a straight lon/lat interpolation', () => {
    const lerpLat = (STOCKHOLM.latitude + KAABA.latitude) / 2;
    const [, arcLat] = at(greatCirclePoints(STOCKHOLM, KAABA, 3), 1, 'arc points');
    // ~0.5° ≈ 50 km off the lerp from Stockholm: small in degrees, plainly visible as a
    // curve across the map, and far above any floating-point noise.
    expect(arcLat - lerpLat).toBeGreaterThan(0.3);

    // And it bows to ONE side for the whole length — never crossing back south of the
    // lerp, which is what would make the drawn curve wobble rather than arc.
    const pts = greatCirclePoints(STOCKHOLM, KAABA, 21);
    for (let i = 0; i < pts.length; i++) {
      const t = i / (pts.length - 1);
      const lerp = STOCKHOLM.latitude + (KAABA.latitude - STOCKHOLM.latitude) * t;
      expect(at(pts, i, 'arc points')[1]).toBeGreaterThanOrEqual(lerp - 1e-9);
    }
  });

  // Degenerate inputs must yield a usable degenerate path, not a row of NaNs that Skia
  // would turn into an invisible-or-garbage stroke.
  it('collapses to the origin when both ends coincide', () => {
    const pts = greatCirclePoints(KAABA, KAABA, 5);
    for (const [lon, lat] of pts) {
      expect(Number.isFinite(lon)).toBe(true);
      expect(Number.isFinite(lat)).toBe(true);
    }
    expect(pts[2]).toEqual([KAABA.longitude, KAABA.latitude]);
  });

  it('refuses invalid coordinates and degenerate sample counts', () => {
    expect(() => greatCirclePoints({ latitude: Number.NaN, longitude: 18 }, KAABA, 8)).toThrow(
      RangeError,
    );
    expect(() => greatCirclePoints(STOCKHOLM, { latitude: 0, longitude: 999 }, 8)).toThrow(
      RangeError,
    );
    // A single point is not a path; a fractional count would make t = i/(n−1) meaningless.
    expect(() => greatCirclePoints(STOCKHOLM, KAABA, 1)).toThrow(RangeError);
    expect(() => greatCirclePoints(STOCKHOLM, KAABA, 12.5)).toThrow(RangeError);
  });
});

// The degrees are from a separate calculation (Meeus' low-precision Sun, right ascension and
// sidereal time, azimuth by arccosine with the side taken from the hour angle), not from the
// function under test. Times are UTC: Swedish summer time is two hours ahead, winter time one.
describe('qiblaBySun', () => {
  const MALMO = { latitude: 55.60587, longitude: 13.00073 };
  const KIRUNA = { latitude: 67.85572, longitude: 20.22513 };
  const ISTANBUL = { latitude: 41.01384, longitude: 28.94966 };
  const NEW_YORK = { latitude: 40.7128, longitude: -74.006 };

  it.each([
    // Before noon the Sun is still short of the qibla, after it past it.
    ['Stockholm, summer morning', STOCKHOLM, '2026-06-21T06:00Z', 'Just nu ligger qibla 56 grader till höger om solen.'],
    ['Stockholm, winter afternoon', STOCKHOLM, '2026-12-23T12:00Z', 'Just nu ligger qibla 49 grader till vänster om solen.'],
    ['Malmö, winter morning', MALMO, '2026-12-23T10:00Z', 'Just nu ligger qibla 26 grader till vänster om solen.'],
    ['Istanbul, winter noon', ISTANBUL, '2026-12-23T10:00Z', 'Just nu ligger qibla 28 grader till vänster om solen.'],
    // The far side of the sky: a Sun north of west, and the shadow as the mark.
    ['Stockholm, summer evening', STOCKHOLM, '2026-06-21T18:30Z', 'Just nu ligger qibla 25 grader till höger om din skugga.'],
    ['Kiruna, summer evening', KIRUNA, '2026-06-21T18:00Z', 'Just nu ligger qibla 38 grader till höger om din skugga.'],
    ['New York, spring evening', NEW_YORK, '2026-03-20T21:00Z', 'Just nu ligger qibla 10 grader till vänster om din skugga.'],
    // The two moments when nothing has to be measured.
    ['Stockholm, the Sun at the qibla', STOCKHOLM, '2026-03-20T09:00Z', 'Just nu står solen i qiblas riktning.'],
    ['New York, the Sun opposite it', NEW_YORK, '2026-03-20T20:00Z', 'Just nu faller din skugga mot qibla.'],
  ])('%s', (_, coords, at, sentence) => {
    expect(qiblaBySun(coords, new Date(at))).toBe(sentence);
  });

  it('says nothing by a Sun that is down, on the horizon or nearly overhead', () => {
    expect(qiblaBySun(STOCKHOLM, new Date('2026-12-23T20:00Z'))).toBeNull();
    // 2.4° up in Umeå at eleven on a December morning; under the horizon all day in Kiruna.
    expect(qiblaBySun({ latitude: 63.82842, longitude: 20.25972 }, new Date('2026-12-23T10:00Z'))).toBeNull();
    expect(qiblaBySun(KIRUNA, new Date('2026-12-23T10:00Z'))).toBeNull();
    expect(qiblaBySun(ISTANBUL, new Date('2026-06-21T10:00Z'))).toBeNull();
  });
});

describe('formatKm', () => {
  it('rounds and groups thousands in Swedish style', () => {
    // sv-SE groups with a (thin/no-break) space, not a comma.
    expect(formatKm(412.4)).toMatch(/^412 km$/);
    expect(formatKm(4102).replace(/\s/g, ' ')).toMatch(/^4 ?102 km$/);
  });
});

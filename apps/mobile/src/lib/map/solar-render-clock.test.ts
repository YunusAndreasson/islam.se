import { describe, expect, it } from '@jest/globals';

import { worldSize } from './projection';
import { clockGap, idleSolarInterval, solarRenderInstant } from './solar-render-clock';

const DAY_START = Date.UTC(2026, 9, 24, 22); // Stockholm's 25-hour autumn day.
const NOON = DAY_START + 13 * 3_600_000;

describe('the live drawing clock', () => {
  it('keeps solar displacement below 0.35 pixels, including fractional zooms and midnight', () => {
    for (const zoom of [3, 4, 4.37, 5, 6.2, 7, 8, 8.99, 9.04, 10]) {
      for (const elapsed of [0, 1, 17, 245.75, 499, 501, 12_345, 43_200_123, 89_999_999]) {
        const now = DAY_START + elapsed;
        const drawn = solarRenderInstant(now, DAY_START, zoom, false);
        expect(drawn).toBeGreaterThanOrEqual(DAY_START);
        expect(drawn).toBeLessThanOrEqual(now);
        expect(now - drawn).toBeLessThanOrEqual(500);
        expect((now - drawn) * worldSize(zoom) / 86_400_000).toBeLessThanOrEqual(0.350001);
      }
    }
  });

  it('sleeps between subpixel steps at rest and avoids fast JS timers at city zoom', () => {
    expect(idleSolarInterval(4)).toBe(2000);
    expect(idleSolarInterval(11)).toBe(0);
    for (const zoom of [3, 5, 6.2, 7, 8, 8.5, 9.04, 10, 11]) {
      const interval = idleSolarInterval(zoom);
      if (!interval) continue;
      expect(interval).toBeGreaterThanOrEqual(100);
      expect(interval * worldSize(zoom) / 86_400_000).toBeLessThanOrEqual(0.25);
    }
  });

  it('sleeps at every zoom while no line is near the frame', () => {
    for (const zoom of [4, 8.7, 11, 14, 22]) expect(idleSolarInterval(zoom, false)).toBe(2000);
    expect(idleSolarInterval(11, true)).toBe(0);
  });

  it('reuses the same primitive between overview samples', () => {
    const now = DAY_START + 1_001;
    expect(solarRenderInstant(now + 16, DAY_START, 4, false))
      .toBe(solarRenderInstant(now, DAY_START, 4, false));
    expect(solarRenderInstant(now + 500, DAY_START, 4, false))
      .toBeGreaterThan(solarRenderInstant(now, DAY_START, 4, false));
  });

  it('preserves the exact instant during scrubbing', () => {
    const now = DAY_START + 12_345.67;
    expect(solarRenderInstant(now, DAY_START, 4, true)).toBe(now);
    expect(solarRenderInstant(now, DAY_START, 14, true)).toBe(now);
  });

  // Each new instant redraws the whole canvas, and at these zooms the map can lie still for
  // minutes with a line crossing it.
  it('draws a resting town at 30 frames a second, and never above 60', () => {
    const perSecond = (zoom: number) => {
      const drawn = new Set<number>();
      // A 120 Hz screen.
      for (let i = 0; i < 120; i++) drawn.add(solarRenderInstant(NOON + i * 1000 / 120, DAY_START, zoom, false));
      return drawn.size;
    };
    expect(perSecond(11)).toBeLessThanOrEqual(31);
    expect(perSecond(12)).toBeLessThanOrEqual(31);
    for (const zoom of [13, 14, 22]) expect(perSecond(zoom)).toBeLessThanOrEqual(63);
    // At 30 a second a step is still less than a pixel.
    expect(33 * worldSize(12) / 86_400_000).toBeLessThan(1);
  });
});

it('measures a jump on the clock face, so midnight is none', () => {
  const HOUR = 3_600_000, DAY = 24 * HOUR;
  expect(clockGap(3 * HOUR)).toBe(3 * HOUR);
  expect(clockGap(-3 * HOUR)).toBe(3 * HOUR);
  expect(clockGap(DAY - 1000)).toBe(1000);
  expect(clockGap(-(3 * DAY + HOUR))).toBe(HOUR);
  expect(clockGap(20 * HOUR)).toBe(4 * HOUR);
});

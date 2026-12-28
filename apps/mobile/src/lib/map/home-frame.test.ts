import { describe, expect, it } from '@jest/globals';

import { frameDistance, sameFrame, viewportCentreFromBounds } from './home-frame';

const home = { lon: 17.4, lat: 62.1, zoom: 4 };

describe('sameFrame', () => {
  it.each([
    ['the same pose', home, true],
    ['a nudge from the renderer', { lon: 17.6, lat: 62.3, zoom: 4.03 }, true],
    ['a real pan', { ...home, lon: 18 }, false],
    ['a real pinch', { ...home, zoom: 4.2 }, false],
  ])('%s', (_what, frame, same) => {
    expect(sameFrame(frame, home)).toBe(same);
  });

  it('is never true before there is a home', () => {
    expect(sameFrame(home, undefined)).toBe(false);
  });
});

it('weighs the axis that has moved furthest', () => {
  expect(frameDistance({ lon: 17.9, lat: 62.1, zoom: 4.2 }, home)).toBeCloseTo(4);
});

it('takes the centre in Mercator, not halfway between the latitudes', () => {
  const { lon, lat } = viewportCentreFromBounds(10, 55, 24, 69);
  expect(lon).toBe(17);
  expect(lat).toBeGreaterThan(62);
  expect(lat).toBeLessThan(63);
});

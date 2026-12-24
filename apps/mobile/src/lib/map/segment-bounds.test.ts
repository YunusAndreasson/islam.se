import { describe, expect, it } from '@jest/globals';

import { anyBlockInside, segmentBounds } from './segment-bounds';

// Two lines: one box around (0,0)–(2,2), and two boxes far to the right of it.
const BOUNDS = [Float64Array.of(0, 0, 2, 2), Float64Array.of(10, 0, 12, 2, 20, 0, 22, 2)];

describe('anyBlockInside', () => {
  it('finds a box of any line, the last one of the last line too', () => {
    expect(anyBlockInside(BOUNDS, 1, 1, 5, 5)).toBe(true);
    expect(anyBlockInside(BOUNDS, 19, -1, 30, 5)).toBe(true);
    // The rectangle inside the box, and the box inside the rectangle.
    expect(anyBlockInside(BOUNDS, 0.5, 0.5, 1, 1)).toBe(true);
    expect(anyBlockInside(BOUNDS, -5, -5, 5, 5)).toBe(true);
  });

  it('is false between the boxes, and on every side of them', () => {
    expect(anyBlockInside(BOUNDS, 13, 0, 19, 2)).toBe(false);
    expect(anyBlockInside(BOUNDS, -5, 0, -1, 2)).toBe(false);
    expect(anyBlockInside(BOUNDS, 23, 0, 30, 2)).toBe(false);
    expect(anyBlockInside(BOUNDS, 0, -5, 30, -1)).toBe(false);
    expect(anyBlockInside(BOUNDS, 0, 3, 30, 5)).toBe(false);
  });

  it('is false with no lines, and with lines too short to have a box', () => {
    expect(anyBlockInside([], 0, 0, 1, 1)).toBe(false);
    expect(anyBlockInside([segmentBounds(new Float64Array()), segmentBounds(Float64Array.of(0, 0))], 0, 0, 1, 1)).toBe(false);
  });

  it('counts a box that only touches the edge or the corner', () => {
    expect(anyBlockInside(BOUNDS, 2, 0, 5, 2)).toBe(true);
    expect(anyBlockInside(BOUNDS, 2, 2, 5, 5)).toBe(true);
    expect(anyBlockInside(BOUNDS, 2.001, 0, 5, 2)).toBe(false);
  });

  it('never rejects a rectangle a segment crosses with both ends outside it', () => {
    const line = segmentBounds(Float64Array.of(-10, 5, 10, 5));
    expect(anyBlockInside([line], -1, 4, 1, 6)).toBe(true);
  });
});

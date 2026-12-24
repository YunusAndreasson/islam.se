// Each box covers 32 segments (33 vertices). Neighbouring boxes share the end
// vertex so even a long segment crossing the viewport belongs to a complete box.
export const BLOCK_STRIDE = 32 * 2;
const cache = new WeakMap<Float64Array, Float64Array>();

export function segmentBounds(path: Float64Array): Float64Array {
  const cached = cache.get(path);
  if (cached) return cached;
  const boxes = new Float64Array(Math.ceil(Math.max(0, path.length - 2) / BLOCK_STRIDE) * 4);
  for (let start = 0, k = 0; start + 2 < path.length; start += BLOCK_STRIDE, k += 4) {
    let left = path[start]!, right = left, top = path[start + 1]!, bottom = top;
    const end = Math.min(start + BLOCK_STRIDE, path.length - 2);
    for (let i = start + 2; i <= end; i += 2) {
      const x = path[i]!, y = path[i + 1]!;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    boxes[k] = left;
    boxes[k + 1] = top;
    boxes[k + 2] = right;
    boxes[k + 3] = bottom;
  }
  cache.set(path, boxes);
  return boxes;
}

export function outsideBlock(boxes: Float64Array, k: number, left: number, top: number, right: number, bottom: number) {
  'worklet';
  return boxes[k]! > right || boxes[k + 2]! < left || boxes[k + 1]! > bottom || boxes[k + 3]! < top;
}

/** Whether any box of any line reaches the rectangle. A cheap no: false means no line is in
 *  it, while true only means one may be, since a box is wider than the line inside it. */
export function anyBlockInside(bounds: readonly Float64Array[], left: number, top: number, right: number, bottom: number): boolean {
  'worklet';
  for (let j = 0; j < bounds.length; j++) {
    const boxes = bounds[j]!;
    for (let k = 0; k + 3 < boxes.length; k += 4) {
      if (!outsideBlock(boxes, k, left, top, right, bottom)) return true;
    }
  }
  return false;
}

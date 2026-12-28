import { BLOCK_STRIDE, segmentBounds } from './segment-bounds';
import { projectedPolyline } from './line-geometry';
import { type Camera, mercX, mercY, type ScreenPoint, worldSize } from './projection';

/** Distance in screen points, so the touch allowance stays usable at every zoom. */
export function distanceToLine(point: ScreenPoint, line: readonly (readonly [number, number])[], camera: Camera): number {
  if (line.length < 2) return Infinity;
  // The screen is a uniform scale and translation of Mercator. Transform the tap
  // once, then compare it to the same vertices the field and its pill already drew.
  const scale = worldSize(camera.zoom);
  const x = mercX(camera.lon) + (point.x - camera.width / 2) / scale;
  const y = mercY(camera.lat) + (point.y - camera.height / 2) / scale;
  const path = projectedPolyline(line);
  let nearestSquared = Infinity;
  // Seed the search with real vertices. A box farther away than the
  // nearest sample cannot improve the answer, even on a folded line.
  const boxes = path.length > BLOCK_STRIDE * 2 ? segmentBounds(path) : null;
  if (boxes) {
    for (let i = 0; i < path.length; i += BLOCK_STRIDE) {
      const dx = x - path[i]!, dy = y - path[i + 1]!;
      nearestSquared = Math.min(nearestSquared, dx * dx + dy * dy);
    }
  }
  for (let i = 2; i < path.length; i += 2) {
    if (boxes && i % BLOCK_STRIDE === 2) {
      const k = (i - 2) / BLOCK_STRIDE * 4;
      const dx = Math.max(0, boxes[k]! - x, x - boxes[k + 2]!);
      const dy = Math.max(0, boxes[k + 1]! - y, y - boxes[k + 3]!);
      if (dx * dx + dy * dy > nearestSquared) {
        i += BLOCK_STRIDE - 2;
        continue;
      }
    }
    const fromX = path[i - 2]!;
    const fromY = path[i - 1]!;
    const dx = path[i]! - fromX;
    const dy = path[i + 1]! - fromY;
    const length = dx * dx + dy * dy;
    const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((x - fromX) * dx + (y - fromY) * dy) / length));
    const offsetX = x - fromX - t * dx;
    const offsetY = y - fromY - t * dy;
    nearestSquared = Math.min(nearestSquared, offsetX * offsetX + offsetY * offsetY);
  }
  return Math.sqrt(nearestSquared) * scale;
}

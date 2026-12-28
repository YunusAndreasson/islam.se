// One prayer line's geometry, in the forms the map draws and hit-tests it in.
//
// Three consumers read the same line: the Skia overlay draws it, the RN pill rides it, and
// a tap on the map measures the distance to it. They used to project it separately, and
// only the Skia copy applied the sun's drift between rebuilds — so at city zoom a pill sat
// hundreds of pixels from the line it named, and a tap on the drawn line missed. Everything
// a consumer needs is computed here once per build, and the drift is one function.
import type { SkPathBuilder } from 'react-native-skia';

import type { LonLat } from '@/lib/coordinates';
import { BLOCK_STRIDE, outsideBlock, segmentBounds } from './segment-bounds';
import { type Camera, mercX, mercY, worldSize } from './projection';

/** The drift ceiling (ms): slightly longer than one live tick. A geometry older than this
 *  is stale, and extrapolating it further would fling the lines across the map. */
export const MAX_DRIFT_MS = 45_000;

const SOLAR_DAY_MS = 86_400_000;

/** How far past the viewport a line still reaches into it: the next line's halo is 17 px wide
 *  with a blur of 9, so a stretch just offscreen lights the edge. */
export const CULL_MARGIN_PX = 40;

export interface LineGeometry {
  /** Each polyline as interleaved normalised-Mercator x, y — camera-independent. */
  merc: Float64Array[];
  bounds: Float64Array[];
  /** The first vertex. Native float32 geometry is stored relative to it, where float32
   *  keeps far more precision than near world x = 0.5. */
  originX: number;
  originY: number;
  /** The farthest vertex from the origin, in Mercator units — bounds the rounding error. */
  radius: number;
  /** The instant (ms epoch) the contour was traced for; the drift is measured from here. */
  builtAt: number;
}

type Polyline = readonly Readonly<LonLat>[];
type Contour = readonly Polyline[];
const projections = new WeakMap<Contour, Float64Array[]>();
const projectedPaths = new WeakMap<Polyline, Float64Array>();

/** A tap can hit-test one path of a drawn contour at any camera position. */
export function projectedPolyline(line: Polyline): Float64Array {
  const cached = projectedPaths.get(line);
  if (cached) return cached;
  const points = new Float64Array(line.length * 2);
  for (let i = 0; i < line.length; i++) {
    const point = line[i]!;
    points[i * 2] = mercX(point[0]);
    points[i * 2 + 1] = mercY(point[1]);
  }
  projectedPaths.set(line, points);
  return points;
}

/** The field and its pill receive the same immutable contour from buildLines. */
export function projectedContour(polylines: Contour): Float64Array[] {
  const cached = projections.get(polylines);
  if (cached) return cached;
  const merc = polylines.map(projectedPolyline);
  projections.set(polylines, merc);
  return merc;
}

export function lineGeometry(polylines: Contour, builtAt: number): LineGeometry {
  const merc = projectedContour(polylines);
  const first = merc[0];
  const originX = first?.[0] ?? 0;
  const originY = first?.[1] ?? 0;
  let radiusSquared = 0;
  for (const arr of merc) {
    for (let i = 0; i + 1 < arr.length; i += 2) {
      const dx = arr[i]! - originX, dy = arr[i + 1]! - originY;
      radiusSquared = Math.max(radiusSquared, dx * dx + dy * dy);
    }
  }
  return { merc, bounds: merc.map(segmentBounds), originX, originY, radius: Math.sqrt(radiusSquared), builtAt };
}

/**
 * How far the sun has carried a line since its contour was traced, in normalised-Mercator x.
 *
 * Every prayer isoline moves west at one world revolution per mean solar day, so between
 * the 30 s rebuilds a line glides at exactly −1/86 400 000 per ms. Zero in preview, where
 * the geometry is exact for the instant, and never extrapolated past MAX_DRIFT_MS.
 *
 * `glide` is the one preview that is not exact: the first run plays the minutes before a
 * prayer by moving the drawn instant on the UI thread, under a contour traced once for the
 * prayer itself. The shift then runs both ways and unclamped. It is exact where it ends, at
 * `builtAt`, and over the few minutes before it the error is far below a pixel.
 */
export function solarDrift(nowMs: number, builtAt: number, preview: boolean, glide = false): number {
  'worklet';
  if (glide) return -(nowMs - builtAt) / SOLAR_DAY_MS;
  if (preview) return 0;
  const dt = nowMs - builtAt;
  if (dt <= 0) return 0;
  return -(dt > MAX_DRIFT_MS ? MAX_DRIFT_MS : dt) / SOLAR_DAY_MS;
}

/**
 * Whether any of these lines is in `cam`'s frame, or can drift into it before it is traced
 * again. The drift only runs west and never past MAX_DRIFT_MS, so the frame is widened by
 * that much on its eastern side. Where the answer is no, nothing on the map moves with the
 * clock, and it can be drawn far less often (see idleSolarInterval).
 */
export function lineNearView(lines: readonly { readonly polylines: Contour }[], cam: Camera): boolean {
  const ws = worldSize(cam.zoom);
  const halfWidth = (cam.width / 2 + CULL_MARGIN_PX) / ws;
  const halfHeight = (cam.height / 2 + CULL_MARGIN_PX) / ws;
  const x = mercX(cam.lon), y = mercY(cam.lat);
  const left = x - halfWidth, right = x + halfWidth + MAX_DRIFT_MS / SOLAR_DAY_MS;
  const top = y - halfHeight, bottom = y + halfHeight;
  return lines.some(({ polylines }) => projectedContour(polylines).some((path) => {
    const boxes = segmentBounds(path);
    for (let i = 2; i + 1 < path.length; i += 2) {
      if (i % BLOCK_STRIDE === 2 && outsideBlock(boxes, (i - 2) / BLOCK_STRIDE * 4, left, top, right, bottom)) {
        i += BLOCK_STRIDE - 2;
        continue;
      }
      const ax = path[i - 2]!, ay = path[i - 1]!, bx = path[i]!, by = path[i + 1]!;
      if (Math.max(ax, bx) >= left && Math.min(ax, bx) <= right &&
          Math.max(ay, by) >= top && Math.min(ay, by) <= bottom) return true;
    }
    return false;
  }));
}

/**
 * The camera under which UNdrifted geometry projects to where the drifted line is drawn.
 *
 * Drift is a pure shift in Mercator x, and Mercator x is linear in longitude, so moving the
 * line by `driftX` is the same as moving the camera by −360·driftX degrees. Anything that
 * places or measures against a line (its pill, label clipping, a tap's distance) projects
 * through this, and lands exactly where the Skia path is drawn without knowing about drift.
 */
export function driftedCamera(cam: Camera, driftX: number): Camera {
  'worklet';
  if (driftX === 0) return cam;
  return { lon: cam.lon - driftX * 360, lat: cam.lat, zoom: cam.zoom, width: cam.width, height: cam.height };
}

/** What `appendProjected` draws into — a Skia path builder in the app, a recorder in tests. */
export type PathSink = {
  [K in 'moveTo' | 'lineTo']: (...point: Parameters<SkPathBuilder[K]>) => void;
};

/**
 * Projects a line to screen points into `sink`, skipping every segment whose bounding box
 * lies wholly outside the viewport grown by `margin` (the halo's reach). The pen lifts
 * across a skipped run and comes down at the next drawn segment, so visible stretches stay
 * joined exactly as before. A segment with both ends offscreen still draws when its box
 * crosses the viewport — at street zoom one segment can span the whole screen.
 *
 * `cull: false` projects every vertex, for when a trim fraction must mean the same point of
 * the line as it does on the full path.
 */
export function appendProjected(
  sink: PathSink,
  merc: readonly Float64Array[],
  cam: Camera,
  driftX: number,
  margin: number,
  cull: boolean,
  bounds?: readonly Float64Array[],
): void {
  'worklet';
  const ws = worldSize(cam.zoom);
  const ox = cam.width / 2 - mercX(cam.lon) * ws;
  const oy = cam.height / 2 - mercY(cam.lat) * ws;
  const minX = -margin;
  const minY = -margin;
  const maxX = cam.width + margin;
  const maxY = cam.height + margin;
  // Expand the coarse rejection rectangle by one pixel to keep rounding at
  // its edges conservative. The exact per-segment test below is unchanged.
  const left = (minX - 1 - ox) / ws - driftX, right = (maxX + 1 - ox) / ws - driftX;
  const top = (minY - 1 - oy) / ws, bottom = (maxY + 1 - oy) / ws;
  for (let j = 0; j < merc.length; j++) {
    const arr = merc[j]!;
    const boxes = cull && bounds?.[j];
    let penDown = false;
    let px = 0;
    let py = 0;
    for (let i = 0; i + 1 < arr.length; i += 2) {
      if (boxes && i % BLOCK_STRIDE === 2 &&
          outsideBlock(boxes, (i - 2) / BLOCK_STRIDE * 4, left, top, right, bottom)) {
        penDown = false;
        i += BLOCK_STRIDE - 2;
        if (i + 1 >= arr.length) break;
        px = (arr[i]! + driftX) * ws + ox;
        py = arr[i + 1]! * ws + oy;
        continue;
      }
      const mx = arr[i];
      const my = arr[i + 1];
      // Pairs by construction; a half pair would put a NaN in the path, and one NaN vertex
      // blanks the whole path — which is every prayer line at once.
      if (mx === undefined || my === undefined) break;
      const x = (mx + driftX) * ws + ox;
      const y = my * ws + oy;
      if (i === 0) {
        px = x;
        py = y;
        if (!cull) {
          sink.moveTo(x, y);
          penDown = true;
        }
        continue;
      }
      if (!cull) {
        sink.lineTo(x, y);
      } else if (
        (px < minX && x < minX) ||
        (px > maxX && x > maxX) ||
        (py < minY && y < minY) ||
        (py > maxY && y > maxY)
      ) {
        penDown = false;
      } else {
        if (!penDown) {
          sink.moveTo(px, py);
          penDown = true;
        }
        sink.lineTo(x, y);
      }
      px = x;
      py = y;
    }
  }
}

/**
 * How far a point is from the nearest stretch of a contour, in kilometres (Infinity for no
 * contour at all).
 *
 * The first run tells a reader that their prayer begins when its line reaches their town,
 * and plays that arrival. Far north in midwinter and midsummer a contour stops short of the
 * towns beyond it, so "a line exists" is not "a line reaches this town": this is the
 * difference, measured. Flat-earth distance on a local scale, which is exact enough at the
 * tens of kilometres that matter here.
 */
export function contourDistanceKm(polylines: readonly (readonly (readonly number[])[])[], point: readonly [number, number]): number {
  const KM_PER_DEG = 111.2;
  const kx = Math.cos((point[1] * Math.PI) / 180) * KM_PER_DEG;
  let nearest = Infinity;
  for (const line of polylines) {
    for (let i = 0; i + 1 < line.length || (i === 0 && line.length === 1); i++) {
      const a = line[i]!;
      const b = line[i + 1] ?? a;
      const ax = (a[0]! - point[0]) * kx, ay = (a[1]! - point[1]) * KM_PER_DEG;
      const bx = (b[0]! - point[0]) * kx, by = (b[1]! - point[1]) * KM_PER_DEG;
      const dx = bx - ax, dy = by - ay;
      const span = dx * dx + dy * dy;
      // The point of the segment nearest the origin (the town).
      const t = span === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / span));
      const d = Math.hypot(ax + t * dx, ay + t * dy);
      if (d < nearest) nearest = d;
    }
  }
  return nearest;
}


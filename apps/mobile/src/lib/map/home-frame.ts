// The map's settled poses: what the reader opened to, what the app is holding, and whether
// two of them are the same view. The screen (src/app/bonetider.tsx) owns the refs; the
// arithmetic lives here.
import { invMercY, mercY } from './projection';

/** A settled camera pose, in the unpadded viewport-centre convention below. */
export interface Frame {
  lon: number;
  lat: number;
  zoom: number;
}

// How far two settled poses may differ and still be the same view for the reader's
// purposes: ~0.5° lat/lon (~50 km) or 0.05 zoom — enough to ignore floating-point drift
// and MapLibre's own constraint nudges, small enough that any real pan or pinch exceeds them.
const FRAME_ZOOM_TOLERANCE = 0.05;
const FRAME_DEGREE_TOLERANCE = 0.5;

/** How far apart two poses are, in units of the tolerances above: 1 is the edge of "the
 *  same view", and the three axes weigh exactly as they do in that test. */
export function frameDistance(a: Frame, b: Frame): number {
  return Math.max(
    Math.abs(a.zoom - b.zoom) / FRAME_ZOOM_TOLERANCE,
    Math.abs(a.lat - b.lat) / FRAME_DEGREE_TOLERANCE,
    Math.abs(a.lon - b.lon) / FRAME_DEGREE_TOLERANCE,
  );
}

/** Whether two settled poses are the same view for the reader's purposes. */
export function sameFrame(a: Frame, b: Frame | undefined): boolean {
  return b !== undefined && frameDistance(a, b) <= 1;
}

// The lat/lon at the geometric centre of the visible viewport, derived from the
// reported bounds. We use this — NOT `event.nativeEvent.center` — because in
// maplibre-react-native v11 (aligned with MapLibre GL JS) `center` is the camera's
// TARGET, which is shifted by any active Camera padding (e.g. our initial fitBounds
// reserves space at the bottom for the dock, so the reported `center` is ~135 px
// north of the actual viewport centre). Our Skia + RN-marker projections both anchor
// cam.lat/cam.lon at (width/2, height/2) — using the padded centre put every city
// ~50 svenska mil south of where the basemap actually rendered it (the user's
// report). Bounds are unpadded and unambiguous.
export function viewportCentreFromBounds(
  west: number, south: number, east: number, north: number,
): { lon: number; lat: number } {
  return {
    lon: (west + east) / 2,
    lat: invMercY((mercY(north) + mercY(south)) / 2),
  };
}

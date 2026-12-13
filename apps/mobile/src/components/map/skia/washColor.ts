// Straight-alpha CPU twin of twilight() in washShader.ts. The floating controls
// sample this at the selected place. CanvasKit tests check shader parity.
// RGB channels are 0..255, alpha is 0..1. Only the shader premultiplies.
import { type RGBA, type WashStops, washStopsLight } from '@/lib/solar/palette';

const DEG = Math.PI / 180;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Full RGBA blend (rgb + alpha), no rounding — mirrors SkSL `mix(half4, half4, t)`. */
function mix4(a: RGBA, b: RGBA, t: number): RGBA {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t), lerp(a[3], b[3], t)];
}

/**
 * The twilight colour at one point, from the sun's altitude (deg, <0 = below horizon) and
 * hour angle (deg). `stops` defaults to the LIGHT palette so test thresholds stay stable;
 * the runtime shader substitutes light/dark stops via washStopsFor(scheme).
 */
export function washColorAt(
  altDeg: number,
  haDeg: number,
  stops: WashStops = washStopsLight,
): RGBA {
  if (altDeg >= 0) return stops.DAY; // sun up → clear basemap (incl. midnight sun)
  const d = -altDeg; // depression below the horizon, degrees

  // At high latitudes the horizon can be close to solar noon or midnight.
  // Crossfade through both turns without a discontinuity at ±180 degrees.
  const warmth = Math.sin(haDeg * DEG);
  const horizon = mix4(stops.DAWN_COOL, stops.DUSK_WARM, smoothstep(-0.65, 0.65, warmth));
  const gold = smoothstep(0, 0.6, -warmth) * (1 - smoothstep(1, 3.8, d));
  const tint = mix4(horizon, stops.DAWN_WARM, gold);

  // Fade the horizon to clear using alpha alone. Mixing in night blue here
  // would turn sunrise grey. Keep deepening the veil after the hue settles.
  const night = smoothstep(4, 10, d);
  const r = lerp(tint[0], stops.NIGHT[0], night);
  const g = lerp(tint[1], stops.NIGHT[1], night);
  const b = lerp(tint[2], stops.NIGHT[2], night);
  const a = lerp(tint[3] * smoothstep(0, 1.15, d), stops.NIGHT[3], smoothstep(4, 14, d));
  return [Math.round(r), Math.round(g), Math.round(b), a];
}

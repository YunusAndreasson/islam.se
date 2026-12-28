// Straight-alpha CPU twin of twilight() in washShader.ts. The floating controls
// sample this at the selected place. CanvasKit tests check shader parity.
// RGB channels are 0..255, alpha is 0..1. Only the shader premultiplies.
import { type RGBA, type WashStops, washStopsLight } from '@/lib/solar/palette';
import { PLAIN_EDGES, type TwilightEdges } from '@/lib/solar/twilight';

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
 * hour angle (deg). `edges` are the sun's depressions at the lines that bound the night there
 * (lib/solar/twilight). `stops` defaults to the LIGHT palette so test thresholds stay stable;
 * the runtime shader substitutes light/dark stops via washStopsFor(scheme).
 */
export function washColorAt(
  altDeg: number,
  haDeg: number,
  stops: WashStops = washStopsLight,
  edges: TwilightEdges = PLAIN_EDGES,
): RGBA {
  const d = -altDeg; // depression below the horizon, degrees

  // At high latitudes the horizon can be close to solar noon or midnight.
  // Crossfade through both turns without a discontinuity at ±180 degrees.
  const warmth = Math.sin(haDeg * DEG);
  const evening = smoothstep(-0.65, 0.65, warmth);
  // Where the glow begins (Maghrib, Shurūq), and how much deeper the night does (ʿIshāʾ, Fajr).
  // Never quite nothing: where the night is about to run out the four lines meet.
  const horizon = lerp(edges[2], edges[0], evening);
  const span = Math.max(lerp(edges[3], edges[1], evening) - horizon, 0.3);
  const x = d - horizon;

  // The glow starts at the line and is whole a degree below it, steepest at the start: eased in
  // at both ends it left a pale strip between the line and its colour, 25 dp wide in Lapland,
  // where the sun goes down at a slant. By alpha alone: night blue here would turn sunrise grey.
  const rise = Math.max(0, Math.min(1, (x + 0.1) / 1.1));
  if (rise <= 0) return stops.DAY; // sun up → clear basemap (incl. midnight sun)
  const glow = rise * (2 - rise);
  const gold = smoothstep(0, 0.6, -warmth) * (1 - smoothstep(0.25, Math.min(2.6, 0.25 + span * 0.6), x));
  const tint = mix4(mix4(stops.DAWN_COOL, stops.DUSK_WARM, evening), stops.DAWN_WARM, gold);

  // Between the lines the glow cools slowly, less than half of the way. The rest of the way is
  // the step across ʿIshāʾ's line, just wide enough to be soft.
  const turn = Math.max(0.25, Math.min(0.6, 0.2 * span));
  const night = lerp(0.42 * smoothstep(0.2, 1, x / span), 1, smoothstep(span - 0.7 * turn, span + 1.3 * turn, x));
  const r = lerp(tint[0], stops.NIGHT[0], night);
  const g = lerp(tint[1], stops.NIGHT[1], night);
  const b = lerp(tint[2], stops.NIGHT[2], night);
  // How dark the night is, is the sun's: a June night after ʿIshāʾ is blue, and light.
  const a = lerp(tint[3], stops.NIGHT[3], night * (0.4 + 0.6 * smoothstep(4, 14, d))) * glow;
  return [Math.round(r), Math.round(g), Math.round(b), a];
}

// The twilight wash as a GPU fragment shader (SkSL). It colours every pixel by the SUN'S
// REAL DEPRESSION below the horizon at that pixel's lon/lat and the displayed instant —
// civil → nautical → astronomical twilight → true night — rather than by the prayer-time
// intervals. That is what makes the night physically honest: Malmö in late May only sinks to
// astronomical twilight (a luminous deep blue, never black) while Kiruna barely dips below
// the horizon, and the two are joined by a smooth latitude gradient with no boundary line.
//
// WHERE along that depression the colour turns is the prayer lines' to say (lib/solar/twilight):
// the glow begins at Maghrib's line and ends at Shurūq's, and the night's blue takes over at
// ʿIshāʾ's and leaves at Fajr's. The four depressions come in per latitude (u_edges); how dark the
// night is remains the sun's own business. No per-point times texture is needed for either.
//
// The sun maths mirrors altitudeFrom() in src/lib/solar/sun.ts (NOAA): declination and the
// equation of time are computed once per date on the CPU and passed in; the per-pixel hour
// angle → altitude is done here. washShader.test.ts renders this SkSL in CanvasKit and holds
// every sampled pixel to washColorAt() in ./washColor.ts. Keep both in sync.
//
// Palette uniforms let the same effect serve both themes.
import type { RGBA, WashStops } from '@/lib/solar/palette';
import { EDGE_COARSE, EDGE_COARSE_STEP, EDGE_FINE_STEP, EDGE_NODES, EDGE_SPLIT_Y } from '@/lib/solar/twilight';

function shaderColor([r, g, b, a]: RGBA): readonly [number, number, number, number] {
  // Preserve the precision of the old shader literals.
  return [
    Number((r / 255).toFixed(5)),
    Number((g / 255).toFixed(5)),
    Number((b / 255).toFixed(5)),
    Number(a.toFixed(5)),
  ];
}

export function washPaletteUniforms(stops: WashStops) {
  return {
    C_DAY: shaderColor(stops.DAY),
    C_DUSK: shaderColor(stops.DUSK_WARM),
    C_DAWN: shaderColor(stops.DAWN_COOL),
    C_DAWN_WARM: shaderColor(stops.DAWN_WARM),
    C_NIGHT: shaderColor(stops.NIGHT),
  };
}

/** A SkSL float literal. */
const lit = (v: number): string => v.toFixed(12);

/** The two nodes either side of `u`, by halving: a runtime effect may only index an array with a
 *  constant, so the search is written out. Five comparisons per pixel. */
function edgeLookup(lo: number, hi: number): string {
  if (hi - lo === 1) return `a = u_edges[${lo}]; b = u_edges[${hi}];`;
  const mid = (lo + hi) >> 1;
  return `if (u < ${mid}.0) { ${edgeLookup(lo, mid)} } else { ${edgeLookup(mid, hi)} }`;
}

/**
 * Twilight RuntimeEffect. Uniforms:
 *  - u_worldSize  : 512 · 2^zoom (MapLibre's pixel world size at the camera zoom).
 *  - u_viewport   : canvas size in dp (matches the project()/unproject() space).
 *  - u_center     : camera centre in normalised Mercator (mx, my).
 *  - u_utcMin     : the displayed instant as UTC minutes-of-day (0–1440).
 *  - u_eotMin     : equation of time (minutes) for the date.
 *  - u_sinDecl, u_cosDecl : sine and cosine of the date's solar declination — constant for
 *                   the frame, so they are taken once on the CPU, not twice per pixel.
 *  - u_pixelRatio : device pixels per dp, so the dither noise varies per DEVICE pixel.
 *  - u_edges      : the sun's depression at Maghrib, ʿIshāʾ, Shurūq and Fajr for each of the
 *                   twilight table's latitudes (lib/solar/twilight).
 */
export const WASH_SKSL = `
uniform float u_worldSize;
uniform float2 u_viewport;
uniform float2 u_center;
uniform float u_utcMin;
uniform float u_eotMin;
uniform float u_sinDecl;
uniform float u_cosDecl;
uniform float u_pixelRatio;

const float PI = 3.141592653589793;
const float DEG = 0.017453292519943295;

uniform half4 C_DAY;
uniform half4 C_DUSK;
uniform half4 C_DAWN;
uniform half4 C_DAWN_WARM;
uniform half4 C_NIGHT;

uniform float4 u_edges[${EDGE_NODES}];

// The edges at a Mercator y: Maghrib, ʿIshāʾ, Shurūq, Fajr. Keep in sync with edgesAt.
float4 edgesAt(float my) {
  float u = my < ${lit(EDGE_SPLIT_Y)}
    ? ${EDGE_COARSE}.0 + (${lit(EDGE_SPLIT_Y)} - my) / ${lit(EDGE_FINE_STEP)}
    : ${EDGE_COARSE}.0 - (my - ${lit(EDGE_SPLIT_Y)}) / ${lit(EDGE_COARSE_STEP)};
  u = clamp(u, 0.0, ${(EDGE_NODES - 1.001).toFixed(3)});
  float4 a;
  float4 b;
  ${edgeLookup(0, EDGE_NODES - 1)}
  return mix(a, b, fract(u));
}

// Twilight colour from the sun's depression (deg), hour angle (deg) and the edges there.
// Keep in sync with washColorAt, where the steps are explained.
half4 twilight(float d, float haDeg, float4 edges) {
  float warmth = sin(haDeg * DEG);
  float evening = smoothstep(-0.65, 0.65, warmth);
  float horizon = mix(edges.z, edges.x, evening);
  float span = max(mix(edges.w, edges.y, evening) - horizon, 0.3);
  float x = d - horizon;
  float rise = clamp((x + 0.1) / 1.1, 0.0, 1.0);
  if (rise <= 0.0) { return C_DAY; }
  float glow = rise * (2.0 - rise);
  float gold = smoothstep(0.0, 0.6, -warmth) * (1.0 - smoothstep(0.25, min(2.6, 0.25 + span * 0.6), x));
  half4 tint = mix(mix(C_DAWN, C_DUSK, evening), C_DAWN_WARM, gold);
  float turn = clamp(0.2 * span, 0.25, 0.6);
  float night = mix(0.42 * smoothstep(0.2, 1.0, x / span), 1.0,
    smoothstep(span - 0.7 * turn, span + 1.3 * turn, x));
  half3 rgb = mix(tint.rgb, C_NIGHT.rgb, night);
  float a = mix(tint.a, C_NIGHT.a, night * (0.4 + 0.6 * smoothstep(4.0, 14.0, d))) * glow;
  return half4(rgb, a);
}

half4 main(float2 fragCoord) {
  // Screen pixel → normalised Mercator (inverse of project() in projection.ts).
  float mx = (fragCoord.x - u_viewport.x * 0.5) / u_worldSize + u_center.x;
  float my = (fragCoord.y - u_viewport.y * 0.5) / u_worldSize + u_center.y;
  float lon = mx * 360.0 - 180.0;
  // The latitude is never needed, only its sine and cosine, and Mercator y gives both from
  // one exp: lat = gd(t) with t = 2π(½ − my), and sin gd(t) = tanh t, cos gd(t) = sech t.
  // Written out from e^t (runtime SkSL has no hyperbolic builtins); |t| ≤ π on the map,
  // so e^2t ≤ ~535 stays far inside float range.
  float e = exp((0.5 - my) * 2.0 * PI);
  float e2 = e * e;
  float sinLat = (e2 - 1.0) / (e2 + 1.0);
  float cosLat = 2.0 * e / (e2 + 1.0);

  // Sun hour angle + altitude at this point and instant (NOAA; mirrors sun.ts altitudeFrom).
  float tst = u_utcMin + u_eotMin + 4.0 * lon;     // true solar time, minutes (4 min per °E)
  float ha = tst / 4.0 - 180.0;                     // hour angle, degrees (0 at solar noon)
  ha = ha - 360.0 * floor((ha + 180.0) / 360.0);    // normalise to [−180, 180)
  float sinAlt = sinLat * u_sinDecl + cosLat * u_cosDecl * cos(ha * DEG);

  // Full daylight is decided on the sine; only a pixel in twilight or night pays for the asin
  // and the lookup. 0.06 is 3.4° up, past the earliest a line can be asked to begin its glow.
  half4 c = sinAlt >= 0.06 ? C_DAY : twilight(-asin(max(sinAlt, -1.0)) / DEG, ha, edgesAt(my));
  // ±0.5/255 ordered dither so the slow twilight ramps don't band on 8-bit output
  // (visible especially in the dark-mode navy night, where the banding lives in the
  // ALPHA ramp — hence alpha is dithered too). Interleaved gradient noise (Jimenez):
  // stable per pixel, mediump-safe (no large-argument sin hash), no derivatives.
  // Gated on c.a so daytime pixels stay exactly transparent. Dither is a render
  // detail of main(), not part of the twilight() compositing spec — washColor.ts
  // (the tested twin) deliberately does not mirror it.
  // The noise is indexed by DEVICE pixel: fragCoord is in dp, and on a 3× screen a dp
  // pattern repeats over 3 × 3 device pixels — a visible grain instead of a dither.
  if (c.a > 0.0) {
    float2 px = floor(fragCoord * u_pixelRatio);
    float n = fract(52.9829189 * fract(0.06711056 * px.x + 0.00583715 * px.y));
    half d = half((n - 0.5) / 255.0);
    c = clamp(c + half4(d, d, d, d), half4(0.0), half4(1.0));
  }
  // Runtime-shader output is premultiplied.
  return half4(c.rgb * c.a, c.a);
}
`;

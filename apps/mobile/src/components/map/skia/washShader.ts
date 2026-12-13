// The twilight wash as a GPU fragment shader (SkSL). It colours every pixel by the SUN'S
// REAL DEPRESSION below the horizon at that pixel's lon/lat and the displayed instant —
// civil → nautical → astronomical twilight → true night — rather than by the prayer-time
// intervals. That is what makes the night physically honest: Malmö in late May only sinks to
// astronomical twilight (a luminous deep blue, never black) while Kiruna barely dips below
// the horizon, and the two are joined by a smooth latitude gradient with no boundary line.
// It also means the wash needs no per-point times texture at all — just the camera and three
// solar uniforms — so the old grid texture / sentinel fill / polar mask are gone.
//
// The sun maths mirrors altitudeFrom() in src/lib/solar/sun.ts (NOAA): declination and the
// equation of time are computed once per date on the CPU and passed in; the per-pixel hour
// angle → altitude is done here. washShader.test.ts renders this SkSL in CanvasKit and holds
// every sampled pixel to washColorAt() in ./washColor.ts. Keep both in sync.
//
// Palette uniforms let the same effect serve both themes.
import type { RGBA, WashStops } from '@/lib/solar/palette';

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

// Twilight colour from the sun's altitude (deg, <0 = below horizon) and hour angle (deg).
half4 twilight(float altDeg, float haDeg) {
  if (altDeg >= 0.0) { return C_DAY; }     // sun up → clear basemap (incl. midnight sun)
  float d = -altDeg;                        // depression below the horizon, degrees
  // Keep in sync with washColorAt. Only opacity falls away at the horizon.
  float warmth = sin(haDeg * DEG);
  half4 horizon = mix(C_DAWN, C_DUSK, smoothstep(-0.65, 0.65, warmth));
  float gold = smoothstep(0.0, 0.6, -warmth) * (1.0 - smoothstep(1.0, 3.8, d));
  half4 tint = mix(horizon, C_DAWN_WARM, gold);
  half3 rgb = mix(tint.rgb, C_NIGHT.rgb, smoothstep(4.0, 10.0, d));
  float a = mix(tint.a * smoothstep(0.0, 1.15, d), C_NIGHT.a, smoothstep(4.0, 14.0, d));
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

  // Sun up is decided on the sine; only a pixel in twilight or night pays for the asin.
  half4 c = sinAlt >= 0.0 ? C_DAY : twilight(asin(max(sinAlt, -1.0)) / DEG, ha);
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

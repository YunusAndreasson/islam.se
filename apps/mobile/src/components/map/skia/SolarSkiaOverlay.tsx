// The Skia field layer: a transparent Canvas above the MapLibre basemap that draws the
// twilight wash (a GPU shader) and the sweeping prayer lines (projected SkPaths with a
// Gaussian-blur glow, a crisp core, and a sweep-in trim). They are drawn
// here, on the GPU and the UI thread, and not as MapLibre fill and line layers, so that
// scrubbing the day stays smooth and the wash is a continuous gradient, not polygons.
//
// Geometry lives in lon/lat; this canvas draws in screen px. We mirror MapLibre's
// projection (src/lib/map/projection.ts) from a camera shared value so the overlay
// stays glued to the basemap as the map pans/zooms — the line paths re-project on the
// UI thread (useDerivedValue), and the wash shader re-projects per pixel from camera
// uniforms. `pointerEvents="none"` lets map gestures fall through.
import {
  BlurMask,
  Canvas,
  Circle,
  DashPathEffect,
  Fill,
  Group,
  LinearGradient,
  Path,
  Shader,
  Skia,
  vec,
} from 'react-native-skia';
import * as Sentry from '@sentry/react-native';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { PixelRatio, Platform, StyleSheet } from 'react-native';
import {
  Easing,
  ReduceMotion,
  type SharedValue,
  useAnimatedReaction,
  useReducedMotion,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { type PrayerKey } from '@/lib/prayer-times';
import { atZoom, DUST_PRESENCE_STOPS, DUST_RADIUS_STOPS } from '@/lib/map/dust';
import { appendProjected, CULL_MARGIN_PX, lineGeometry, solarDrift } from '@/lib/map/line-geometry';
import { type Camera, mercX, mercY, project, worldSize } from '@/lib/map/projection';
import { anyBlockInside } from '@/lib/map/segment-bounds';
import { clockGap, JUMP_MS } from '@/lib/map/solar-render-clock';
import { useSolarRenderNow } from '@/lib/map/useSolarRenderNow';
import { visibleLineRange } from '@/lib/map/visible-line';
import { canTransformSolarPath } from '@/lib/map/path-precision';
import type { LonLat } from '@/lib/coordinates';
import { PRAYER_STROKES, polarBoundaryColorFor, prayerColorFor, washStopsFor } from '@/lib/solar/palette';
import type { PolarBoundary } from '@/lib/solar/sun';
import { plainTwilight, type Twilight } from '@/lib/solar/twilight';
import { useActiveScheme } from '@/theme/useColors';
import { canvasColor } from '@/theme/wide-color';
import { WASH_SKSL, washPaletteUniforms } from './washShader';

/** A camera move the map has just begun toward a prayer (the lean catching up after the app
 *  was opened or brought back): when it started, how long it takes and where it ends. The
 *  next prayer's line is drawn in over the same time, across the frame the move ends on. */
export interface LeanSweep {
  id: number;
  /** Epoch ms the move was issued. */
  at: number;
  ms: number;
  camera: Camera;
}

/** One prayer's contour for this instant: its colour key + the smoothed lon/lat lines. */
export interface PrayerLineData {
  prayer: PrayerKey;
  polylines: [number, number][][];
}

/** One of the viewed day's prayers at the reader's own place. */
export interface PrayerMoment {
  prayer: PrayerKey;
  at: number;
}

/** A prayer instant that just arrived at the user's location (live mode): blooms a
 *  soft prayer-hued ring from the brass dot. `id` is the prayer's epoch-ms instant —
 *  stable across re-renders, so a bloom plays exactly once per arrival. */
export interface PrayerArrival {
  prayer: PrayerKey;
  id: number;
}

interface Props {
  /** Stockholm day window for the displayed instant — turns nowFraction into a real time. */
  dayStart: number;
  dayLength: number;
  /** The wash's sun, and where it changes colour: from the lattice `lines` are drawn from, so
   *  the two agree (lib/solar/twilight). Without it, the sky's own. */
  twilight?: Twilight;
  /** Displayed instant as a fraction of the Stockholm day (drives the wash; UI-thread). */
  nowFraction: SharedValue<number>;
  /** The instant the line GEOMETRY was built for (clock.now). nowFraction glides ahead
   *  of it between live ticks; the gap drives the worklet drift that keeps the lines
   *  moving at the sun's true rate instead of stepping every tick. */
  geometryNow: number;
  /** Direct time preview: full current contours, without live drift or entrance/exit effects. */
  preview?: boolean;
  /** The previewed instant moves on the UI thread under geometry traced once (the first
   *  run's playback): lines follow it by drift. See solarDrift. */
  glide?: boolean;
  /** Arm the upcoming line only once the map is painted and foregrounded. */
  entranceEnabled?: boolean;
  /** Draw every line whole, with no entrance. For a basemap in trouble: the lines are then
   *  the part of the screen still telling the truth, and an entrance waiting for a painted
   *  map would hold the next prayer's line at zero length for as long as the trouble lasts. */
  still?: boolean;
  /** The latest catch-up of the lean, if the screen has one: see {@link LeanSweep}. */
  leanSweep?: SharedValue<LeanSweep | null>;
  /** Map camera (centre/zoom/viewport), updated from MapLibre region events. */
  camera: SharedValue<Camera>;
  /** The active prayer contours at this instant, from buildLines. */
  lines: PrayerLineData[];
  /** The user's next prayer — its line is drawn brighter/thicker. Null if tomorrow's. */
  nextKey: PrayerKey | null;
  selectionAt?: number;
  /** The next prayer when it is IMMINENT (within the breathing window) — its halo
   *  breathes gently, the visual "prayer is about to begin" signal. Null otherwise. */
  imminentKey: PrayerKey | null;
  /** The user's location ([lon, lat]) — the arrival bloom radiates from here. */
  userPoint: [number, number];
  /** Latest live-mode prayer arrival, or null before the first one. */
  arrival: PrayerArrival | null;
  /** The viewed day's prayers at `userPoint`: previewing past one of them blooms too, because
   *  that is the moment its line runs through the reader's dot. */
  moments?: readonly PrayerMoment[];
  /** Set to true by a jump the reader asked for (a prayer tapped, »Nu«): the sky then rolls to
   *  the new hour, as the slider's thumb does, instead of being cut to it. Consumed here. */
  rollSky?: SharedValue<boolean>;
  /** Raised from 0 to 1 when the lines have come up on this canvas, for the pills that name them. */
  namesIn?: SharedValue<number>;
  /** The polar daylight boundary for this date (null off-season) — a static dashed
   *  reference line marking where sunrise/fajr/maghrib/ishaʾ cease to exist. */
  polarBoundary: PolarBoundary | null;
  /** The latitude the ʿAṣr line ends at in the dark of the year, or null: see LineEnds. */
  asrEnd?: number | null;
  /** Screen y above which the boundary line is not drawn: the band a heading set directly on
   *  the map occupies (the opening plate's title). The line is a full-width rule, so inside
   *  that band it strikes through the heading. 0, the default, draws it wherever it falls. */
  boundaryClearAbove?: number;
  /** The mosques ([lon, lat]) whose national-view specks the wash must leave clear — see
   *  WashClearings. Empty when the reader has hidden the mosque layer. */
  mosquePoints?: readonly LonLat[];
}

export function SolarSkiaOverlay({
  dayStart,
  dayLength,
  twilight,
  nowFraction,
  geometryNow,
  preview = false,
  glide = false,
  entranceEnabled = true,
  still = false,
  leanSweep,
  camera,
  lines,
  nextKey,
  selectionAt,
  imminentKey,
  userPoint,
  arrival,
  moments = NO_MOMENTS,
  rollSky,
  namesIn,
  polarBoundary,
  asrEnd = null,
  boundaryClearAbove = 0,
  mosquePoints = NO_POINTS,
}: Props) {
  // Compile lazily when the overlay mounts. Theme changes only update colour uniforms.
  const scheme = useActiveScheme();
  const palette = useMemo(() => washPaletteUniforms(washStopsFor(scheme)), [scheme]);
  const washEffect = useMemo(() => {
    try {
      return Skia.RuntimeEffect.Make(WASH_SKSL);
    } catch {
      // The native factory throws on a compile error. Keep the paths drawable.
      return null;
    }
  }, []);
  useEffect(() => {
    if (!washEffect) {
      Sentry.captureException(new Error('Map twilight shader failed to compile'));
    }
  }, [washEffect]);

  // The canvas is mounted after the map has painted, and compiles its shader before it can
  // draw. An entrance started at mount ran while there was nothing on screen: the line's
  // sweep was spent before the first frame, and line and wash arrived together in one frame.
  // So the wash fades in, and the line waits for it. The wait is counted in frames'
  // timestamps: a UI thread held up by the first draw holds the wait up with it. The fade is
  // an opacity INSIDE the canvas, starting at zero: a fade on the view around it starts a
  // frame or more after the canvas has shown itself in full, which is a flash.
  const reduceMotion = useReducedMotion();
  const appear = useSharedValue(reduceMotion ? 1 : 0);
  const settled = useSharedValue(0);

  // The day's sun and the four edges of its night, for the shader: they change with the day.
  const solar = useMemo(
    () => twilight ?? plainTwilight(new Date(dayStart + dayLength / 2)),
    [twilight, dayStart, dayLength],
  );

  // During a glide, equal drawing samples suppress downstream path/shader updates.
  // The pills read the same sample (MapMarkersOverlay), so they drift with these lines.
  const renderNow = useSolarRenderNow(nowFraction, dayStart, dayLength, camera, preview);

  // How far the sky still is from the instant on view, while it rolls there after a jump. The
  // wash alone: lines and pills measure their drift from that instant and must stand on it.
  const skyLag = useSharedValue(0);
  // THE OTHER JUMP is nobody's wish: the app is taken out of the pocket hours later, or the
  // reader comes back from another screen, and the live instant is simply another one. Cut to it,
  // the sky changed colour between two frames. Rolled there, it would show hours that nobody
  // asked to see again. So the sky that was there fades out as the present one fades in.
  const pastNow = useSharedValue(0);
  const past = useSharedValue(0);
  useAnimatedReaction(() => renderNow.get(), (now, prev) => {
    if (prev === null || now === prev) return;
    const left = prev + skyLag.get() - now;
    if (rollSky?.get()) {
      rollSky.set(false);
      if (Math.abs(left) < JUMP_MS || Math.abs(left) > SKY_ROLL_MAX_MS) return;
      skyLag.set(left);
      skyLag.set(withTiming(0, { duration: SKY_ROLL_MS, easing: Easing.inOut(Easing.cubic) }));
    } else if (!preview && clockGap(left) >= JUMP_MS) {
      skyLag.set(0);
      pastNow.set(prev);
      past.set(1);
      past.set(withTiming(0, { duration: RETURN_MS, easing: Easing.inOut(Easing.quad) }));
    }
  });
  const present = useDerivedValue(() => 1 - past.get());
  const pastShown = useDerivedValue(() => past.get() > 0);

  // Wash uniforms, recomputed on the UI thread whenever the camera or instant changes — so
  // the wash follows pans/zooms and scrubs without a React render. u_utcMin is the displayed
  // instant as UTC minutes-of-day; the shader turns each pixel's lon into local solar time.
  const washAt = (nowMs: number, c: Camera) => {
    'worklet';
    return {
      u_worldSize: 512 * 2 ** c.zoom,
      u_viewport: [c.width, c.height],
      u_center: [mercX(c.lon), mercY(c.lat)],
      u_utcMin: (nowMs / 60_000) % 1440,
      u_eotMin: solar.eotMin,
      u_sinDecl: solar.sinDecl,
      u_cosDecl: solar.cosDecl,
      u_pixelRatio: PIXEL_RATIO,
      u_edges: solar.edges,
      ...palette,
    };
  };
  const washUniforms = useDerivedValue(() => washAt(renderNow.get() + skyLag.get(), camera.get()));
  // At rest it is drawn with nothing and follows nothing.
  const pastUniforms = useDerivedValue(() => washAt(pastNow.get(), pastShown.get() ? camera.get() : STILL_CAMERA));

  // The sun's hour angle carries every prayer isoline westward at exactly one world
  // revolution per mean solar day, so between geometry rebuilds each line DRIFTS on the UI
  // thread at the physically exact first-order rate (lib/map/line-geometry solarDrift).
  // nowFraction glides ahead of geometryNow between live ticks (see LiveFraction's predictive
  // withTiming) and each 30 s rebuild re-anchors the true shape. Each line measures the
  // drift from the instant ITS geometry was built — see PrayerLine.

  // Active prayers this instant, by key, so the fixed BOUNDARY/CROSSING maps can look
  // them up (hooks must be unconditional → we always render all 6 PrayerLine slots).
  // An absent contour has no build instant. A stable zero keeps its empty native path
  // across scrub updates. A line fading out retains its last active instant below.
  const byPrayer = useMemo(() => {
    const m = new Map<PrayerKey, [number, number][][]>();
    for (const l of lines) m.set(l.prayer, l.polylines);
    return m;
  }, [lines]);

  // The boundary the canvas actually draws. It lags `polarBoundary` by one fade on the
  // way OUT: when the date is scrubbed past the season edge and the boundary goes null,
  // we hold the last value while `boundaryFade` eases to 0, then clear — so the line
  // (and the tip-dissolve mask below) dissolve instead of popping off the map.
  const [shownBoundary, setShownBoundary] = useState<PolarBoundary | null>(polarBoundary);
  // Render-phase derived state (the react.dev "storing information from previous
  // renders" pattern): a live boundary is adopted immediately; clearing is deferred
  // to the fade-out callback below.
  if (polarBoundary != null && shownBoundary !== polarBoundary) setShownBoundary(polarBoundary);
  const boundaryFade = useSharedValue(polarBoundary ? 1 : 0);
  useEffect(() => {
    if (polarBoundary != null) {
      boundaryFade.set(withTiming(1, { duration: 400 }));
    } else {
      boundaryFade.set(withTiming(0, { duration: 400 }, (finished) => {
        'worklet';
        if (finished) scheduleOnRN(setShownBoundary, null);
      }));
    }
  }, [polarBoundary, boundaryFade]);

  // The boundary is a constant latitude (independent of longitude), so in a north-up
  // Mercator it's a perfectly horizontal screen line: one y, full viewport width.
  // Re-projected on the UI thread so it stays glued to the map through pans/zooms.
  const shownBoundaryLat = shownBoundary?.lat ?? null;
  const polarBoundaryPath = useDerivedValue(() => {
    const b = Skia.PathBuilder.Make();
    if (shownBoundaryLat == null) return b.detach();
    const cam = camera.get();
    const y = project(0, shownBoundaryLat, cam).y;
    if (y < boundaryClearAbove) return b.detach();
    b.moveTo(0, y);
    b.lineTo(cam.width, y);
    return b.detach();
  });
  // The dashes belong to the map, not the screen: the pattern is phased by the world x of
  // the screen's left edge, so a pan carries the dashes with the ground instead of the
  // dashes standing still while the boundary slides under them.
  const boundaryDashPhase = useDerivedValue(() => {
    if (shownBoundaryLat == null) return 0;
    const cam = camera.get();
    const worldLeft = mercX(cam.lon) * worldSize(cam.zoom) - cam.width / 2;
    const phase = worldLeft % DASH_PERIOD;
    return phase < 0 ? phase + DASH_PERIOD : phase;
  });
  // Dashed, no glow — reads as a *boundary*, deliberately unlike the glowing solid prayer
  // sweeps. Kept faint: a quiet reference line. Warm gold for midnight sun, cool blue for
  // polar night, echoing each phenomenon's light — the hues live in lib/solar/palette,
  // beside the caption's, so the two cannot drift apart. The stroke is painted by a
  // horizontal gradient whose ends are the SAME hue at alpha 0 (not 'transparent' =
  // black@0, which would interpolate a dark fringe), so the dashes breathe out at the
  // screen edges instead of being cut by them.
  const boundaryPalette = polarBoundaryColorFor(shownBoundary?.kind ?? 'midnight-sun', scheme);
  const boundaryColors = useMemo(() => {
    const rgb = boundaryPalette.line.join(', ');
    const alpha = boundaryPalette.lineAlpha;
    return [0, alpha, alpha, 0].map((a) => canvasColor(`rgba(${rgb}, ${a})`));
  }, [boundaryPalette]);
  // The edge fade spans the live viewport width (the path is horizontal, so only x matters).
  const boundaryGradEnd = useDerivedValue(() =>
    shownBoundaryLat == null ? ORIGIN : { x: camera.get().width, y: 0 },
  );

  // Tip-dissolve mask geometry: a vertical ramp hanging just south of the boundary.
  // dstOut erases where the mask is opaque — fully north of the line (also wiping any
  // Catmull-Rom overshoot), easing to nothing DISSOLVE_PX below it, so the four polar
  // prayers' lines (halo included) melt into the boundary rather than stopping dead.
  const dissolveStart = useDerivedValue(() =>
    shownBoundaryLat == null ? ORIGIN : { x: 0, y: project(0, shownBoundaryLat, camera.get()).y },
  );
  const dissolveEnd = useDerivedValue(() =>
    shownBoundaryLat == null
      ? ORIGIN
      : { x: 0, y: project(0, shownBoundaryLat, camera.get()).y + DISSOLVE_PX },
  );
  const dissolveActive = shownBoundary != null;
  // The same ramp for ʿAṣr, which stops short of the far north in the dark of the year.
  const asrDissolveStart = useDerivedValue(() =>
    asrEnd == null ? ORIGIN : { x: 0, y: project(0, asrEnd, camera.get()).y },
  );
  const asrDissolveEnd = useDerivedValue(() =>
    asrEnd == null ? ORIGIN : { x: 0, y: project(0, asrEnd, camera.get()).y + DISSOLVE_PX },
  );
  const asrDissolves = asrEnd != null && byPrayer.has('asr');

  const renderPrayerLine = (prayer: PrayerKey) => (
    <PrayerLine
      key={prayer}
      polylines={byPrayer.get(prayer) ?? EMPTY}
      camera={camera}
      renderNow={renderNow}
      past={past}
      geometryNow={byPrayer.has(prayer) ? geometryNow : 0}
      preview={preview}
      glide={glide}
      entranceEnabled={entranceEnabled}
      still={still}
      settled={settled}
      leanSweep={prayer === nextKey ? leanSweep : undefined}
      selectionAt={prayer === nextKey ? selectionAt : undefined}
      isNext={prayer === nextKey}
      imminent={prayer === imminentKey}
      scheme={scheme}
      color={canvasColor(prayerColorFor(prayer, scheme))}
    />
  );

  return (
    // `highBitDepth` renders into a surface with more than 8 bits per channel (16-bit
    // float on iOS, 10-bit on Android) — aimed straight at the twilight wash, whose
    // slow ramps are the one thing on this canvas that bands. It does NOT replace the
    // ordered dither in washShader.ts: Skia only guarantees the extra precision
    // survives composition on Android when the view is also `opaque`, which this
    // overlay can never be — it sits transparently over the basemap. So the dither
    // stays as the floor for Android and for any device that falls back to 8-bit,
    // and this prop lifts the ceiling where the surface can carry it. iOS only: since
    // Skia 2.13 Android refuses it on a non-opaque surface outright, falling back to
    // 8-bit and logging a warning on every mount (SkiaBaseView.resolveHighBitDepth).
    <Canvas
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      highBitDepth={Platform.OS === 'ios'}
    >
      <Entrance appear={appear} settled={settled} namesIn={namesIn} reduceMotion={reduceMotion} />
      <Group opacity={appear}>
      {washEffect && (
        <Fill opacity={present}>
          {/* Pure per-pixel sun geometry — no image inputs. */}
          <Shader source={washEffect} uniforms={washUniforms} />
        </Fill>
      )}
      {washEffect && (
        // Added, not laid over: the canvas is empty but for the present wash, so the two sum to
        // an even blend. One over the other let the daylight through halfway, a blink at night.
        <Fill opacity={past} blendMode="plus">
          <Shader source={washEffect} uniforms={pastUniforms} />
        </Fill>
      )}
      {/* Straight after the wash and before anything else, so these erase the wash alone:
          a prayer line crossing the reader's dot still draws over it. */}
      {washEffect && (
        <WashClearings camera={camera} userPoint={userPoint} mosquePoints={mosquePoints} />
      )}

      {shownBoundaryLat != null && (
        <Path
          path={polarBoundaryPath}
          style="stroke"
          strokeCap="round"
          strokeWidth={1}
          opacity={boundaryFade}
        >
          <LinearGradient
            start={vec(0, 0)}
            end={boundaryGradEnd}
            colors={boundaryColors}
            positions={BOUNDARY_FADE_POSITIONS}
          />
          {/* Round caps grow each dash by strokeWidth/2, so the gap is widened to keep
              the airy rhythm of the old butt-cap [4, 6]. */}
          <DashPathEffect intervals={DASH_INTERVALS} phase={boundaryDashPhase} />
        </Path>
      )}

      {/* The four prayers whose lines cease to exist past the polar boundary, in an
          offscreen layer ONLY while a boundary is shown: the dstOut gradient fill at the
          end of the layer dissolves their tips into the line. The layer toggles via the
          `layer` prop alone, so these slots never remount and keep their reveal/fade
          state across season edges. The dashed boundary line itself sits OUTSIDE the
          layer and is never erased. */}
      <Group layer={dissolveActive}>
        {BOUNDARY_PRAYERS.map(renderPrayerLine)}
        {dissolveActive && (
          <Fill blendMode="dstOut" opacity={boundaryFade}>
            {/* black→transparent: same rgb either side, so only alpha interpolates. */}
            <LinearGradient
              start={dissolveStart}
              end={dissolveEnd}
              colors={DISSOLVE_COLORS}
            />
          </Fill>
        )}
      </Group>

      {/* Dhuhr and ʿAsr exist at every latitude (the sun always transits), so they cross
          the boundary undimmed — outside the dissolve layer. ʿAṣr has an end of its own in the
          dark of the year (LineEnds), and melts into it the same way. */}
      {renderPrayerLine('dhuhr')}
      <Group layer={asrDissolves}>
        {renderPrayerLine('asr')}
        {asrDissolves && (
          <Fill blendMode="dstOut">
            <LinearGradient start={asrDissolveStart} end={asrDissolveEnd} colors={DISSOLVE_COLORS} />
          </Fill>
        )}
      </Group>

      {/* The arrival bloom — the sweep's payoff. The moment a prayer's line reaches the
          user's city, a soft prayer-hued ring radiates once from the brass dot: when its
          time arrives, and when a preview carries the line past the dot. */}
      <ArrivalBloom
        camera={camera}
        point={userPoint}
        scheme={scheme}
        arrival={arrival}
        moments={preview ? moments : NO_MOMENTS}
        renderNow={renderNow}
        dayStart={dayStart}
      />
      </Group>
    </Canvas>
  );
}

const EMPTY: [number, number][][] = [];
const NO_POINTS: readonly LonLat[] = [];
const NO_MOMENTS: readonly PrayerMoment[] = [];
const ORIGIN = { x: 0, y: 0 };
/** Device pixels per dp, for the wash dither (washShader.ts). Fixed for the process. */
const PIXEL_RATIO = PixelRatio.get();

/** The reader's dot: its glow is 13 px (LocationLayer), cleared exactly, feathered — so the
 *  dot and its halo keep their own colour at every hour without a hard disc of daylight. */
const DOT_CLEAR_R = 13;
const DOT_CLEAR_BLUR = 3;
/** Each mosque speck: its own radius plus a hair, feathered — just enough to uncover the
 *  speck's soft edge. Measured on the emulator at ʿIshāʾ: a 1.5 dp pad uncovered a disc three
 *  times the speck's size, which read as a pale halo on land and a teal disc of raw sea colour
 *  at every coastal mosque. The cost of keeping it tight is a sliver of tint at the speck's
 *  edge while a pan outruns the camera mirror, which nobody sees on a 1 dp speck in motion. */
const SPECK_CLEAR_PAD = 0.5;
const SPECK_CLEAR_BLUR = 0.5;
/** A camera step bigger than this (px of pan, or zoom levels) counts as the map MOVING. The
 *  lean-in's own steps (lib/map/approach) stay far below both, so it never closes the holes. */
const MOTION_PX = 1.5;
const MOTION_ZOOM = 0.004;
/** How quickly the holes close, how long the camera must rest before they reopen, and how
 *  they come back. */
const CLOSE_MS = 60;
const REOPEN_DELAY_MS = 150;
const REOPEN_MS = 220;

/**
 * Holes in the wash where the reader's dot and the mosques are.
 *
 * Both are NATIVE MapLibre layers, so they sit under this canvas, and the wash tinted them
 * with everything else. At noon that is invisible. At Maghrib and ʿIshāʾ the wash is a
 * terracotta or a night blue, and the reader reported they could "hardly
 * see" their own position or a mosque. Nothing native can draw above a sibling view, so
 * instead the wash is erased (dstOut) exactly where they sit: they keep their own colour
 * at every hour, and stay native — glued to the basemap, with the mosques' zoom gating
 * intact. Only the hole follows the camera mirror, and a frame of lag there costs a sliver
 * of tint at an edge, not a misplaced marker.
 *
 * The mosque holes track the SPECK tier only, through the same lib/map/dust curves the
 * specks are drawn with, and vanish with it by ~z7.8. The glyph tier is left alone: its
 * collision hides an unknown subset of mosques, and a hole where a glyph was culled would be
 * an empty patch of daylight.
 *
 * THE LAG. The holes follow the camera MIRROR, which MapLibre feeds through JS a frame or
 * more behind its own render. At rest the two coincide; in a fast move they do not — during
 * the Återställ animation the dot's hole trailed the dot by ~30 px as a detached pale blob
 * (seen on the emulator). So the holes close while the camera moves and reopen once it
 * rests: in motion the dot and the specks are briefly tinted, which is how they always
 * looked, and nothing is ever uncovered where they are not.
 */
function WashClearings({
  camera,
  userPoint,
  mosquePoints,
}: {
  camera: SharedValue<Camera>;
  userPoint: [number, number];
  mosquePoints: readonly LonLat[];
}) {
  const open = useSharedValue(1);
  /** Runs out once the camera has been still for REOPEN_DELAY_MS. Drawn by nothing. */
  const rest = useSharedValue(0);
  useAnimatedReaction(
    () => camera.get(),
    (cam, prev) => {
      if (!prev) return;
      const ws = worldSize(cam.zoom);
      const panX = (mercX(cam.lon) - mercX(prev.lon)) * ws;
      const panY = (mercY(cam.lat) - mercY(prev.lat)) * ws;
      if (Math.hypot(panX, panY) <= MOTION_PX && Math.abs(cam.zoom - prev.zoom) <= MOTION_ZOOM) return;
      // Two animations, because only the wait for the camera to rest may start over with each
      // frame of the move. (A timing sent again toward the target it is already heading for
      // carries on where it was.) Closing and waiting in one sequence restarted the close too,
      // so it never finished: the hole trailed the dot through the whole pan, and the path of
      // mosque holes was rebuilt on every frame of it.
      //
      // Runs under Reduce Motion too, on purpose. This is not a decoration: it is what keeps
      // the hole from trailing the dot as a detached blob while the camera outruns the
      // mirror. Left on the system setting, `withTiming` would return its target at once
      // and `withDelay` would skip the wait (Reanimated's documented reduce-motion
      // behaviour), so the holes would never close during a move — and the reader who
      // asked for less motion would get the one artefact this exists to prevent.
      open.set(withTiming(0, { duration: CLOSE_MS, reduceMotion: ReduceMotion.Never }));
      rest.set(0);
      rest.set(withDelay(
        REOPEN_DELAY_MS,
        withTiming(1, { duration: 1, reduceMotion: ReduceMotion.Never }, (finished) => {
          'worklet';
          if (finished) open.set(withTiming(1, { duration: REOPEN_MS, reduceMotion: ReduceMotion.Never }));
        }),
        ReduceMotion.Never,
      ));
    },
  );

  const lon = userPoint[0];
  const lat = userPoint[1];
  const dotX = useDerivedValue(() => project(lon, lat, camera.get()).x);
  const dotY = useDerivedValue(() => project(lon, lat, camera.get()).y);

  // Mercator once per point set, so each frame's work is plain arithmetic.
  const mosqueMerc = useMemo(
    () => mosquePoints.map(([mLon, mLat]) => [mercX(mLon), mercY(mLat)] as const),
    [mosquePoints],
  );
  const speckPresence = useDerivedValue(
    () => atZoom(DUST_PRESENCE_STOPS, camera.get().zoom) * open.get(),
  );
  // Opacity fades continuously. The circle geometry only changes at fully
  // closed or when the camera moves, so reuse the path through the fade.
  const specksOpen = useDerivedValue(() => open.get() > 0);
  const speckHoles = useDerivedValue(() => {
    const cam = camera.get();
    const b = Skia.PathBuilder.Make();
    // Closed (the map is moving) or past the speck tier: nothing to cut, so skip the
    // per-mosque loop that would otherwise run on every frame of every pan.
    if (!specksOpen.get() || atZoom(DUST_PRESENCE_STOPS, cam.zoom) <= 0) return b.detach();
    const r = atZoom(DUST_RADIUS_STOPS, cam.zoom) + SPECK_CLEAR_PAD;
    const ws = worldSize(cam.zoom);
    const cx = mercX(cam.lon);
    const cy = mercY(cam.lat);
    for (let i = 0; i < mosqueMerc.length; i++) {
      const p = mosqueMerc[i]!;
      const x = (p[0] - cx) * ws + cam.width / 2;
      const y = (p[1] - cy) * ws + cam.height / 2;
      if (x < -r || y < -r || x > cam.width + r || y > cam.height + r) continue;
      b.addCircle(x, y, r);
    }
    return b.detach();
  });

  return (
    <>
      <Circle cx={dotX} cy={dotY} r={DOT_CLEAR_R} blendMode="dstOut" opacity={open}>
        <BlurMask blur={DOT_CLEAR_BLUR} style="normal" />
      </Circle>
      {mosqueMerc.length > 0 && (
        <Path path={speckHoles} blendMode="dstOut" opacity={speckPresence}>
          <BlurMask blur={SPECK_CLEAR_BLUR} style="normal" />
        </Path>
      )}
    </>
  );
}

// The prayers whose lines vanish past the polar boundary (no sunrise/sunset up there). The
// other two cross it. A fixed array so the PrayerLine slots — and their hooks — are stable
// across renders.
const BOUNDARY_PRAYERS: PrayerKey[] = ['fajr', 'sunrise', 'maghrib', 'isha'];

/** Any camera at all, for a wash nobody sees. */
const STILL_CAMERA: Camera = { lon: 0, lat: 0, zoom: 0, width: 1, height: 1 };

/** How far (px) south of the boundary the prayer-line tips take to dissolve. */
const DISSOLVE_PX = 56;
const DISSOLVE_COLORS = ['black', 'transparent'];

/** Sweep-in reveal length. Long enough to read as a deliberate pour down the country
 *  (and to show the comet tip), short enough never to feel like a loading animation. */
const REVEAL_MS = 950;

/** How long the overlay takes to fade in over the freshly painted map. */
const OVERLAY_FADE_MS = 320;
/** How long the next prayer's line waits after the canvas mounts before it sweeps in: most
 *  of the fade, so the line is drawn onto a wash that is already there. */
const ENTRANCE_SETTLE_MS = 260;
/** When the pills begin to fade in: as the line's sweep nears the middle of the frame, where the
 *  pill sits. They came up at once, on a map with no line and, on a slow phone, before the map. */
const NAMES_AFTER_MS = ENTRANCE_SETTLE_MS + 0.35 * REVEAL_MS;

const BLOOM_MS = 2400;

/** The light around each line's core: how much wider than the core each step is, and how much of
 *  the edge's strength it has. */
const EDGE_STEPS = [{ wider: 5.6, strength: 0.16 }, { wider: 3.6, strength: 0.26 }, { wider: 1.8, strength: 0.5 }];

/** The next prayer's wake: its own light lying to the EAST of the line, over the land where the
 *  prayer has just begun, so a still map also says which way the line is travelling. */
const WAKE_SHIFT = [{ translateX: 17 }];
const WAKE_WIDTH = 26;
const WAKE_BLUR = 13;

/** The comet tip's trim window — the fraction of the path lit behind the leading edge. */
const TIP_SPAN = 0.085;

/** Edge-fade stops for the boundary dash: solid through the middle 70 % of the screen. */
const BOUNDARY_FADE_POSITIONS = [0, 0.15, 0.85, 1];

/** Round caps grow each dash by strokeWidth/2, so the gap is widened to keep the airy
 *  rhythm of the old butt-cap [4, 6]. */
const DASH_INTERVALS = [3, 7];
const DASH_PERIOD = 10;

/** The sky's roll to an hour the reader jumped to: how long it takes, and which jumps it is for.
 *  A few minutes look the same either way, and a whole day is another day's sky. */
const SKY_ROLL_MS = 520;
const SKY_ROLL_MAX_MS = 24 * 3_600_000;
/** How long the map takes to become the present one when the app is opened again. */
const RETURN_MS = 420;
/** How long a line fades in where it was not a moment ago. */
const LINE_FADE_MS = 300;
/** How long the next prayer's light takes to rise on its line, and to leave the one before. */
const EMPHASIS_MS = 600;

/** A preview that lands further than this from the prayer it passed (a fast drag, a jump across
 *  half the day) has not brought the line to the dot in any way the eye could follow. */
const PASSED_WITHIN_MS = 45 * 60_000;
/** An instant read back from a fraction of the day is a hair off the prayer it was set to. */
const MOMENT_SLACK_MS = 1000;

/** The last arrival whose bloom has played. Module-wide, so remounting the overlay (the map
 *  lesson, a camera reset) does not replay a bloom the reader has already seen. */
let lastBloomId: number | null = null;

/** The prayer a preview has just carried past the dot, or -1: the one nearest to where it is now. */
function momentPassed(moments: readonly PrayerMoment[], from: number, to: number): number {
  'worklet';
  let nearest = -1;
  let gap = PASSED_WITHIN_MS;
  for (let i = 0; i < moments.length; i++) {
    const { at } = moments[i]!;
    const forward = from < at - MOMENT_SLACK_MS && to >= at - MOMENT_SLACK_MS;
    const back = from > at + MOMENT_SLACK_MS && to <= at + MOMENT_SLACK_MS;
    if ((forward || back) && Math.abs(to - at) <= gap) {
      gap = Math.abs(to - at);
      nearest = i;
    }
  }
  return nearest;
}

/** The arrival bloom: when a prayer's sweeping line reaches the user's city (its time
 *  arrives, or a preview passes it), one soft prayer-hued ring + inner glow radiate from the
 *  brass dot and
 *  dissolve — the quiet climax of the sweep. Screen-space radii (not map-space) so the
 *  gesture reads identically at any zoom; the centre re-projects per frame so it stays
 *  glued to the dot through pans. A live one plays once per `arrival.id` (the prayer's epoch
 *  ms), a previewed one on the UI thread, in the frame the slider's own tick is felt. At rest
 *  every opacity is 0, so the mounted slot costs nothing visible. */
function ArrivalBloom({
  camera,
  point,
  scheme,
  arrival,
  moments,
  renderNow,
  dayStart,
}: {
  camera: SharedValue<Camera>;
  point: [number, number];
  scheme: keyof typeof PRAYER_STROKES;
  arrival: PrayerArrival | null;
  moments: readonly PrayerMoment[];
  renderNow: SharedValue<number>;
  dayStart: number;
}) {
  const progress = useSharedValue(1);
  const color = useSharedValue(canvasColor(prayerColorFor('maghrib', scheme)));
  const trigger = arrival?.id;
  const arrivalColor = arrival && canvasColor(prayerColorFor(arrival.prayer, scheme));
  useEffect(() => {
    if (trigger === undefined || !arrivalColor || lastBloomId === trigger) return;
    lastBloomId = trigger;
    color.set(arrivalColor);
    progress.set(0);
    progress.set(withTiming(1, { duration: BLOOM_MS, easing: Easing.out(Easing.cubic) }));
  }, [trigger, arrivalColor, color, progress]);
  const hues = useMemo(() => moments.map((m) => canvasColor(prayerColorFor(m.prayer, scheme))), [moments, scheme]);
  useAnimatedReaction(() => ({ now: renderNow.get(), day: dayStart }), ({ now, day }, prev) => {
    if (!prev || prev.day !== day || prev.now === now) return;
    const passed = momentPassed(moments, prev.now, now);
    const hue = hues[passed];
    if (!hue) return;
    color.set(hue);
    progress.set(0);
    progress.set(withTiming(1, { duration: BLOOM_MS, easing: Easing.out(Easing.cubic) }));
  });
  const lon = point[0];
  const lat = point[1];
  const cx = useDerivedValue(() => project(lon, lat, camera.get()).x);
  const cy = useDerivedValue(() => project(lon, lat, camera.get()).y);
  // Outer ring: expands 10 → 66 px, thinning and fading as it goes.
  const ringR = useDerivedValue(() => 10 + progress.get() * 56);
  const ringWidth = useDerivedValue(() => 2.5 - progress.get() * 1.9);
  const ringOpacity = useDerivedValue(() => (1 - progress.get()) * 0.7);
  // Inner glow: a soft breath of the prayer's hue around the dot itself.
  const glowR = useDerivedValue(() => 6 + progress.get() * 22);
  const glowOpacity = useDerivedValue(() => (1 - progress.get()) * 0.45);
  return (
    <Group>
      <Circle cx={cx} cy={cy} r={glowR} color={color} opacity={glowOpacity}>
        <BlurMask blur={12} style="normal" />
      </Circle>
      <Circle
        cx={cx}
        cy={cy}
        r={ringR}
        style="stroke"
        strokeWidth={ringWidth}
        color={color}
        opacity={ringOpacity}
      >
        <BlurMask blur={3} style="normal" />
      </Circle>
    </Group>
  );
}

/** Starts the entrance: the sky, then the line, then the names. It draws nothing, and is a child
 *  of the canvas because the canvas mounts its children in a pass of its own, which on a slow
 *  phone comes a second or more after the view. Started outside, the sky's fade was spent by
 *  then and the names stood on a map without lines. */
function Entrance({ appear, settled, namesIn, reduceMotion }: {
  appear: SharedValue<number>;
  settled: SharedValue<number>;
  namesIn?: SharedValue<number>;
  reduceMotion: boolean;
}) {
  useEffect(() => {
    appear.set(withTiming(1, { duration: OVERLAY_FADE_MS, easing: Easing.out(Easing.quad) }));
    settled.set(withDelay(ENTRANCE_SETTLE_MS, withTiming(1, { duration: 1 })));
    namesIn?.set(withDelay(reduceMotion ? 0 : NAMES_AFTER_MS, withTiming(1, { duration: LINE_FADE_MS })));
  }, [appear, settled, namesIn, reduceMotion]);
  return null;
}

const PrayerLine = memo(function PrayerLine({
  polylines,
  camera,
  renderNow,
  past,
  geometryNow,
  preview,
  glide,
  entranceEnabled,
  still,
  settled,
  leanSweep,
  isNext,
  selectionAt,
  imminent,
  scheme,
  color,
}: {
  polylines: LonLat[][];
  camera: SharedValue<Camera>;
  /** The instant being drawn, on the UI thread (useSolarRenderNow). */
  renderNow: SharedValue<number>;
  /** What is left of the sky from before a jump, 1 to 0. */
  past: SharedValue<number>;
  /** The instant `polylines` was traced for. */
  geometryNow: number;
  preview: boolean;
  glide: boolean;
  entranceEnabled: boolean;
  still: boolean;
  /** 1 once the canvas has had time to draw: see ENTRANCE_SETTLE_MS. */
  settled: SharedValue<number>;
  leanSweep?: SharedValue<LeanSweep | null>;
  isNext: boolean;
  selectionAt?: number;
  /** The next prayer inside the breathing window: the halo inhales/exhales gently. */
  imminent: boolean;
  scheme: keyof typeof PRAYER_STROKES;
  color: string;
}) {
  const active = polylines.length > 0;

  // Mount/visibility lifecycle: `rendered` keeps the paths mounted through the fade-out
  // so a vanished line dissolves (300 ms) instead of popping off. While inactive the
  // line keeps its LAST geometry (the contour that just vanished). `rendered` is real
  // transition state; the previous geometry is only a committed-value cache, so keeping
  // it in a ref avoids a second render for every active line on each live field update.
  const [rendered, setRendered] = useState(active);
  if (preview ? active !== rendered : active && !rendered) setRendered(active);
  const [retainedPolylines, retainedBuiltAt] = useLastActiveGeometry(active, polylines, geometryNow);
  const visible = preview ? active : rendered;
  const drawPolylines = visible ? (preview ? polylines : retainedPolylines) : EMPTY;
  // A line fading out keeps the geometry it vanished with, so it keeps drifting from THAT
  // contour's instant. Measured from the new geometryNow it jumped east by a tick's drift
  // at the start of every fade — hundreds of pixels at city zoom.
  const builtAt = preview ? geometryNow : retainedBuiltAt;
  const fade = useSharedValue(active ? 1 : 0);
  const reveal = useSharedValue(1);
  const entered = useSharedValue(false);
  const entryStart = useSharedValue(0);
  const entryEnd = useSharedValue(1);
  const reduceMotion = useReducedMotion();
  const animateEntrance = isNext && !preview && !reduceMotion && !still;
  // The next prayer's light, 0 to 1. It rises on the line that becomes next and leaves the one
  // that was: switched in one frame, the line at the reader's dot lost its glow and half its
  // width ten minutes after every prayer.
  const emphasis = useSharedValue(isNext ? 1 : 0);
  const [glowing, setGlowing] = useState(isNext);
  if (isNext && !glowing) setGlowing(true);
  // A line that stood here, plain, before it became next stays where it is, and only its light is
  // drawn in. It used to vanish from the map to be drawn again from the north.
  const [wasNext, setWasNext] = useState(isNext);
  const [standing, setStanding] = useState(false);
  if (wasNext !== isNext) {
    setWasNext(isNext);
    setStanding(isNext && rendered);
  }
  // The comet tip is mounted only while a reveal runs: at rest its trim would still be
  // applied to the whole next-prayer path on every redraw, at opacity 0.
  const [tipLive, setTipLive] = useState(false);

  // The lon/lat → normalised-Mercator half of the projection is camera-independent, so it
  // runs ONCE per geometry change (JS thread), shared with the pills and taps through
  // lib/map/line-geometry. The flat Float64Arrays keep the per-frame worklets allocation-free.
  const geometry = useMemo(() => lineGeometry(drawPolylines, builtAt), [drawPolylines, builtAt]);
  const merc = geometry.merc;

  // Build the immutable native geometry once. Relative coordinates preserve much
  // more float32 precision than a path positioned near world-Mercator x = 0.5.
  const nativePath = useMemo(() => {
    const builder = Skia.PathBuilder.Make();
    for (const line of geometry.merc) {
      for (let i = 0; i + 1 < line.length; i += 2) {
        const x = line[i]! - geometry.originX;
        const y = line[i + 1]! - geometry.originY;
        if (i === 0) builder.moveTo(x, y);
        else builder.lineTo(x, y);
      }
    }
    return builder.detach();
  }, [geometry]);
  const { originX, originY, radius, bounds } = geometry;

  // Pan/zoom/scrub/drift applies a native scale + translate where float32 is safe;
  // the close-zoom fallback projects the original doubles before handing them to Skia.
  // The drift adds the live solar glide: a westward x-shift at the sun's exact rate, so
  // the line keeps moving between the 30 s geometry rebuilds.
  const path = useDerivedValue(() => {
    if (merc.length === 0) return nativePath;
    const cam = camera.get();
    const ws = worldSize(cam.zoom);
    const dx = solarDrift(renderNow.get(), builtAt, preview, glide);
    const b = Skia.PathBuilder.Make();
    const tx = cam.width / 2 + (originX + dx - mercX(cam.lon)) * ws;
    const ty = cam.height / 2 + (originY - mercY(cam.lat)) * ws;
    if (canTransformSolarPath(cam.zoom, ws, radius, tx, ty)) {
      // Transform the path in native Skia instead of crossing JSI for each vertex.
      // It is still in screen space: stroke widths, blur and reveal trims retain
      // their existing semantics. High zoom uses the Float64 projection below.
      b.addPath(nativePath, Skia.Matrix().translate(tx, ty).scale(ws, ws));
      return b.detach();
    }
    // Close in, the line spans far more than the screen, so only the segments near the
    // viewport are handed to Skia — except while a reveal is trimming the path, when a
    // trim fraction has to mean the same point of the line as it does on the full path.
    const trimming = animateEntrance && entered.get() && reveal.get() < 1;
    appendProjected(b, merc, cam, dx, CULL_MARGIN_PX, !trimming, bounds);
    return b.detach();
  });

  // Only inspect visibility while waiting for the current prayer to enter. Geometry
  // projection/length measurement is not driven by the reveal progress itself.
  /** The stretch of this line inside `cam`'s frame, as fractions of its length. */
  const rangeIn = (cam: Camera) => {
    'worklet';
    const ws = worldSize(cam.zoom);
    // Sample drift when a camera or geometry update asks for a visibility check.
    // Subscribing this vertex scan to renderNow would repeat it on drawing frames.
    const cx = mercX(cam.lon) - solarDrift(Date.now(), geometryNow, false);
    const cy = mercY(cam.lat);
    // The next line can be off the screen for hours, and is then asked for in every frame of a
    // pan. Its boxes answer that without projecting a single vertex.
    const halfW = (cam.width / 2 + 1) / ws, halfH = (cam.height / 2 + 1) / ws;
    if (!anyBlockInside(bounds, cx - halfW, cy - halfH, cx + halfW, cy + halfH)) return null;
    const ox = cam.width / 2 - cx * ws;
    const oy = cam.height / 2 - cy * ws;
    const projected = merc.map((line) => {
      const points = new Array<number>(line.length);
      for (let i = 0; i < line.length; i += 2) {
        points[i] = (line[i] ?? 0) * ws + ox;
        points[i + 1] = (line[i + 1] ?? 0) * ws + oy;
      }
      return points;
    });
    return visibleLineRange(projected, cam.width, cam.height);
  };
  const visibleRange = useDerivedValue(() => {
    if (!entranceEnabled || !animateEntrance || entered.get() || !active) return null;
    return rangeIn(camera.get());
  });

  // THE SWEEP AND THE CAMERA. Opened or brought back near a prayer, the map leans in toward
  // the reader over a second or two (bonetider's reconcileLean, a catch-up). The line used to
  // be simply there while the map moved. Now the two are one movement: the line is drawn in
  // over the time the camera has left, across the stretch the camera will end on, so the
  // sweep's leading edge reaches the far side of the frame as the frame comes to rest. A
  // sweep already running is given the camera's time, never started over.
  useAnimatedReaction(
    () => ({
      ready: entranceEnabled && settled.get() === 1, next: isNext, animate: animateEntrance, preview, whole: still,
      range: visibleRange.get(), sweep: leanSweep?.get()?.id ?? 0,
    }),
    ({ ready, next, animate, preview: scrubbing, whole, range, sweep }, previous) => {
      if (!next && !scrubbing) {
        // A later occurrence of this prayer can have its own entrance.
        entered.set(false);
        reveal.set(1);
      } else if (whole) {
        // Already on screen in full, so it does not draw itself in again once the map is back.
        reveal.set(1);
        entered.set(true);
      } else if (!ready) {
        // Keep a completed entrance across screen blur and backgrounding.
        reveal.set(1);
      } else if (scrubbing || !animate) {
        // Direct manipulation cancels a pending or running entrance immediately.
        reveal.set(1);
        if (scrubbing) entered.set(true);
      } else {
        const first = !entered.get() && !!range;
        const again = entered.get() && active && previous != null && sweep !== previous.sweep;
        if (!first && !again) return;
        const lean = leanSweep?.get() ?? null;
        const left = lean ? lean.at + lean.ms - Date.now() : 0;
        const running = entered.get() && reveal.get() < 1;
        if (!running) {
          // Across the frame the camera ends on; the frame it is in now when it is at rest
          // (or when the line is not going to be in the final frame at all).
          const across = (lean && left > 0 ? rangeIn(lean.camera) : null) ?? (first ? range : null);
          if (!across) return;
          entryStart.set(across.start);
          entryEnd.set(across.end);
          entered.set(true);
          reveal.set(0);
          scheduleOnRN(setTipLive, true);
        }
        // Finished or cut short by a scrub, the tip goes with the reveal.
        reveal.set(withTiming(1, {
          duration: Math.max(running ? 0 : REVEAL_MS, left),
          easing: Easing.inOut(Easing.cubic),
        }, () => {
          'worklet';
          scheduleOnRN(setTipLive, false);
        }));
      }
    },
  );
  const trimStart = useDerivedValue(() =>
    animateEntrance && reveal.get() < 1 ? entryStart.get() : 0,
  );
  const trimEnd = useDerivedValue(() => {
    if (!animateEntrance) return 1;
    if (!entered.get()) return 0;
    if (reveal.get() >= 1) return 1;
    return entryStart.get() + (entryEnd.get() - entryStart.get()) * reveal.get();
  });

  // A live contour may dissolve when it disappears, and comes up softly where it was not a
  // moment ago: at the edge of the map in the ordinary course of the day, and in the middle of
  // it when the app is opened again after an hour or the reader returns to now. Preview never
  // retains old lines, and is never waited for.
  const wasRendered = useRef(rendered);
  const shown = useRef(rendered);
  const drawnAt = useRef(geometryNow);
  useEffect(() => {
    const moved = clockGap(geometryNow - drawnAt.current) >= JUMP_MS;
    if (active) drawnAt.current = geometryNow;
    if (preview) {
      fade.set(active ? 1 : 0);
    } else if (active) {
      if (moved || !wasRendered.current) fade.set(0);
      if (moved || !shown.current) fade.set(withTiming(1, { duration: LINE_FADE_MS, easing: Easing.out(Easing.quad) }));
    } else if (wasRendered.current) {
      fade.set(withTiming(0, { duration: 300 }, (finished) => {
        'worklet';
        if (finished) scheduleOnRN(setRendered, false);
      }));
    }
    wasRendered.current = active || rendered;
    shown.current = active;
  }, [active, rendered, preview, fade, geometryNow]);

  // The sky follows the clock by itself; a line waits for its new contour to be traced and
  // committed. After a jump the old one stood, glowing, on a sky hours later than itself, so it
  // leaves with the sky it belongs to and nothing is drawn until the new one is here.
  const opacity = useDerivedValue(() => {
    if (preview) return 1;
    const left = clockGap(renderNow.get() - builtAt) >= JUMP_MS;
    return left ? fade.get() * past.get() : fade.get();
  });

  useEffect(() => {
    emphasis.set(withTiming(isNext ? 1 : 0, { duration: EMPHASIS_MS, easing: Easing.inOut(Easing.quad) }, (finished) => {
      'worklet';
      if (finished && !isNext) scheduleOnRN(setGlowing, false);
    }));
  }, [isNext, emphasis]);

  // "Prayer is about to begin": while this line is the imminent next prayer, its halo
  // breathes — a slow sine inhale/exhale layered onto the steady glow. Calm by design
  // (opacity only, ~4 s period); leaving the window eases the breath back out instead
  // of cutting it.
  const breath = useSharedValue(0);
  useEffect(() => {
    if (!visible || !isNext) {
      breath.set(0);
    } else if (imminent) {
      breath.set(withRepeat(
        withSequence(
          withTiming(1, { duration: 2100, easing: Easing.inOut(Easing.sin) }),
          withTiming(0, { duration: 2100, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        false,
      ));
    } else {
      breath.set(withTiming(0, { duration: 700, easing: Easing.out(Easing.quad) }));
    }
  }, [visible, isNext, imminent, breath]);
  const { edge, edgeOpacity, nextGlow, pulse, wake } = PRAYER_STROKES[scheme];
  // In steps too small to see: at the glow's brightest one of them is a single step of the
  // screen's own 8 bits. Every new value redraws the whole canvas, wash included.
  const haloOpacity = useDerivedValue(() => Math.round((nextGlow + breath.get() * pulse) * emphasis.get() * 128) / 128);
  const wakeOpacity = useDerivedValue(() => wake * emphasis.get());
  const coreWidth = useDerivedValue(() => 2 + 1.4 * emphasis.get());

  // The comet tip leading the sweep-in: a short, bright trim window riding just behind
  // the reveal's leading edge, melting into the line as the reveal completes. Pure path
  // trim — no per-frame contour measuring.
  const tipStart = useDerivedValue(() =>
    Math.max(trimStart.get(), trimEnd.get() - (entryEnd.get() - entryStart.get()) * TIP_SPAN),
  );
  const tipOpacity = useDerivedValue(() => {
    const r = reveal.get();
    return !animateEntrance || !entered.get() || r >= 1 ? 0 : 0.9 * (1 - r * r);
  });

  if (!visible) return null;

  return (
    // The group fade multiplies the per-path opacities below, so the halo/core balance
    // is preserved all the way through a dissolve.
    <Group opacity={opacity}>
      {glowing && (
        <Group transform={WAKE_SHIFT}>
          <Path
            path={path}
            style="stroke"
            strokeCap="round"
            strokeJoin="round"
            color={color}
            strokeWidth={WAKE_WIDTH}
            opacity={wakeOpacity}
            start={preview ? 0 : trimStart}
            end={preview ? 1 : trimEnd}
          >
            <BlurMask blur={WAKE_BLUR} style="normal" />
          </Path>
        </Group>
      )}
      {glowing && (
        <Path
          path={path}
          style="stroke"
          strokeCap="round"
          strokeJoin="round"
          color={color}
          strokeWidth={17}
          opacity={haloOpacity}
          start={preview ? 0 : trimStart}
          end={preview ? 1 : trimEnd}
        >
          <BlurMask blur={9} style="normal" />
        </Path>
      )}
      {/* The light around the core, faint outside and strong inside. As one hard band it was two
          white rails, and at night, when Fajr's own blue sinks into the sky, a railway across
          the map. Strokes and not a blur: every line has them, in every frame of a pan. */}
      {EDGE_STEPS.map(({ wider, strength }) => (
        <EdgeStroke
          key={wider}
          path={path}
          color={edge}
          core={coreWidth}
          wider={wider}
          opacity={edgeOpacity * strength}
          start={preview || standing ? 0 : trimStart}
          end={preview || standing ? 1 : trimEnd}
        />
      ))}
      {/* Crisp core. */}
      <Path
        path={path}
        style="stroke"
        strokeCap="round"
        strokeJoin="round"
        color={color}
        strokeWidth={coreWidth}
        start={preview || standing ? 0 : trimStart}
        end={preview || standing ? 1 : trimEnd}
      />
      {selectionAt !== undefined && entranceEnabled && !still && !reduceMotion && (
        <PreviewTrace key={selectionAt} path={path} color={color} />
      )}
      {/* Comet tip — only luminous while the reveal is running (opacity hits 0 at 1). */}
      {animateEntrance && tipLive && (
        <Path
          path={path}
          style="stroke"
          strokeCap="round"
          strokeJoin="round"
          color={color}
          strokeWidth={6}
          opacity={tipOpacity}
          start={tipStart}
          end={trimEnd}
        >
          <BlurMask blur={5} style="normal" />
        </Path>
      )}
    </Group>
  );
});

/** One step of the light around a core whose width is animated. */
function EdgeStroke({ core, wider, ...stroke }: Pick<React.ComponentProps<typeof Path>, 'path' | 'color' | 'opacity' | 'start' | 'end'> & {
  core: SharedValue<number>;
  wider: number;
}) {
  const width = useDerivedValue(() => core.get() + wider);
  return <Path {...stroke} style="stroke" strokeCap="round" strokeJoin="round" strokeWidth={width} />;
}

/** Retain only the last COMMITTED non-empty geometry for the later fade-out frame.
 *
 * This tiny hook is deliberately outside Compiler analysis: reading a ref during render
 * is normally suspect, but here the inactive render follows an active commit whose effect
 * has already stored the exact geometry being displayed. The cache never drives an active
 * frame and therefore needs no state update of its own. Keeping the exception here lets
 * PrayerLine itself remain Compiler-optimized and removes six redundant state renders per
 * live contour refresh. */
function useLastActiveGeometry(
  active: boolean,
  polylines: LonLat[][],
  builtAt: number,
): readonly [LonLat[][], number] {
  'use no memo';
  const lastGeom = useRef(polylines);
  const lastBuiltAt = useRef(builtAt);
  useEffect(() => {
    if (!active) return;
    lastGeom.current = polylines;
    lastBuiltAt.current = builtAt;
  }, [active, polylines, builtAt]);
  // eslint-disable-next-line react-hooks/refs -- committed snapshot; invariant above
  return active ? [polylines, builtAt] : [lastGeom.current, lastBuiltAt.current];
}

// A finite accent over a fully drawn preview. The gesture never has to wait
// for the trace, and the extra stroke disappears completely at rest.
function PreviewTrace({ path, color }: { path: React.ComponentProps<typeof Path>['path']; color: string }) {
  const progress = useSharedValue(0);
  const [finished, setFinished] = useState(false);
  useEffect(() => {
    progress.set(withTiming(1, { duration: 620, easing: Easing.inOut(Easing.cubic) }, done => {
      'worklet';
      if (done) scheduleOnRN(setFinished, true);
    }));
  }, [progress]);
  const start = useDerivedValue(() => Math.max(0, progress.get() * 1.16 - 0.16));
  const end = useDerivedValue(() => Math.min(1, progress.get() * 1.16));
  return finished ? null : (
    <Path path={path} style="stroke" color={color} strokeCap="round" strokeWidth={6}
      start={start} end={end} />
  );
}

// Prayer labels above the Skia field. The geographic user dot and qibla ray
// live in LocationLayer so MapLibre moves them with its own camera.
import { useState } from 'react';
import { Platform, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import Animated, { FadeIn, FadeOut, type SharedValue, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useSharedValue } from 'react-native-reanimated';

import { driftedCamera, projectedContour, solarDrift } from '@/lib/map/line-geometry';
import { segmentBounds } from '@/lib/map/segment-bounds';
import { type Camera, project } from '@/lib/map/projection';
import { clockGap, JUMP_MS } from '@/lib/map/solar-render-clock';
import { useSolarRenderNow } from '@/lib/map/useSolarRenderNow';
import { insideLabelBand, visibleLineLabel } from '@/lib/map/visible-line-label';
import { PRAYER_LABELS, PRAYER_ORDER, type PrayerKey } from '@/lib/prayer-times';
import type { PrayerLineLabel } from '@/lib/solar/field';
import { polarBoundaryColorFor, prayerColorFor, prayerTextColorFor } from '@/lib/solar/palette';
import type { PolarBoundary } from '@/lib/solar/sun';
import { type Palette, radius, shadow, space, type } from '@/theme/tokens';
import { useActiveScheme, useColors } from '@/theme/useColors';
import { HOME_NAME_MAX_SCALE } from './LocationLayer';
import type { PrayerLineData } from './skia/SolarSkiaOverlay';

interface Props {
  /** The LIVE camera shared value (same one the Skia canvas reads). Projecting against
   *  it on the UI thread keeps the pills glued to the basemap as it pans/zooms
   *  WITHOUT a per-frame React render — the screen only re-renders when the prayer
   *  labels or theme change, not on every camera tick. */
  camera: SharedValue<Camera>;
  /** The same clock inputs the Skia overlay draws the lines from, so each pill drifts with
   *  its line between live rebuilds instead of staying where the line was built. */
  dayStart: number;
  dayLength: number;
  nowFraction: SharedValue<number>;
  /** The instant `lines` and `labels` were built for. */
  geometryNow: number;
  /** Scrub preview: exact geometry, no drift, no fades — as the lines. */
  preview?: boolean;
  /** The first run's playback: the pill rides its line's drift, and arrives with a fade
   *  although this is a preview. See solarDrift. */
  glide?: boolean;
  /** Pill anchors from buildLines: where each active prayer line wants its label. */
  labels: PrayerLineLabel[];
  caption?: string;
  cityPoint?: readonly [number, number];
  lines: PrayerLineData[];
  topInset: number;
  bottomInset: number;
  dockTravel?: SharedValue<number>;
  /** Bottom of the occupied header band, including the status bar. */
  headerBottom?: number;
  nextKey: PrayerKey | null;
  /** 0 until the lines have come up on their canvas, then 1. Without it the names show at once. */
  namesIn?: SharedValue<number>;
  /** The polar daylight boundary for this date (null off-season) — labels the dashed
   *  reference line the Skia overlay draws at the same latitude. */
  polarBoundary: PolarBoundary | null;
}

// The pin is the native LocationLayer dot. Keep its name available even when
// the basemap's glyph tiles are missing offline.
const CITY_MARK = 28;
const CITY_DOT = 14;
export function FirstCityLabel({ camera, point, name, marker, maxZoom = Infinity }: {
  camera: SharedValue<Camera>; point: readonly [number, number]; name: string;
  /** Draw the dot here as well, above the prayer lines: the native one lies under them, and
   *  in the first run the line reaching the dot is the whole point. */
  marker?: boolean;
  /** Gone from this zoom on, over the last tenth of a level: the basemap names it there. */
  maxZoom?: number;
}) {
  const c = useColors();
  const size = useSharedValue({ width: 0, height: 0 });
  const placement = useAnimatedStyle(() => {
    const cam = camera.get();
    const p = project(point[0], point[1], cam);
    const { width, height } = size.get();
    const right = p.x + 12;
    const x = right + width <= cam.width ? right : Math.max(0, p.x - 12 - width);
    const y = Math.max(0, Math.min(cam.height - height, p.y - height / 2));
    const visible = width > 0 && height > 0 && p.x >= 0 && p.x <= cam.width && p.y >= 0 && p.y <= cam.height;
    const near = Math.max(0, Math.min(1, (maxZoom - cam.zoom) * 10));
    return { opacity: visible ? near : 0, transform: [{ translateX: x }, { translateY: y }] };
  });
  const dot = useAnimatedStyle(() => {
    const p = project(point[0], point[1], camera.get());
    return { transform: [{ translateX: p.x - CITY_MARK / 2 }, { translateY: p.y - CITY_MARK / 2 }] };
  });
  return (
    <View pointerEvents="none" style={styles.projectionFrame}>
      {marker && (
        <Animated.View style={[styles.anchor, styles.cityMark, dot]}>
          <View style={[styles.cityHalo, { backgroundColor: c.highlight }]} />
          <View style={[styles.cityDot, { backgroundColor: c.highlight, borderColor: c.surface }]} />
        </Animated.View>
      )}
      <Animated.View collapsable={false} style={[styles.anchor, styles.cityFrame, placement]}
        onLayout={({ nativeEvent: { layout: { width, height } } }) => size.set({ width, height })}>
        <Text maxFontSizeMultiplier={HOME_NAME_MAX_SCALE} style={[styles.cityName, { color: c.ink, textShadowColor: c.paper }]}>{name}</Text>
      </Animated.View>
    </View>
  );
}

export function MapMarkersOverlay({
  camera,
  dayStart,
  dayLength,
  nowFraction,
  geometryNow,
  preview = false,
  glide = false,
  labels,
  caption,
  cityPoint,
  lines,
  topInset,
  bottomInset,
  dockTravel,
  headerBottom = 0,
  nextKey,
  namesIn,
  polarBoundary,
}: Props) {
  const c = useColors();
  const scheme = useActiveScheme();
  const renderNow = useSolarRenderNow(nowFraction, dayStart, dayLength, camera, preview);
  // After a jump (the app opened again hours later, back from a preview) a pill is another pill:
  // it fades in at its new place with its line, where it used to be moved across the map.
  const [drawn, setDrawn] = useState({ at: geometryNow, jumps: 0 });
  if (drawn.at !== geometryNow) {
    const jumped = !preview && clockGap(geometryNow - drawn.at) >= JUMP_MS;
    setDrawn({ at: geometryNow, jumps: drawn.jumps + (jumped ? 1 : 0) });
  }
  // Where two lines meet (Maghrib and ʿIshāʾ at the edge of the midnight sun) their pills were
  // put on top of each other. Every pill reports its place, and one that would cover a pill
  // ahead of it stays away: the next prayer's comes first, then the latest that has begun.
  const places = useSharedValue<Partial<Record<PrayerKey, PillPlace>>>({});
  const ahead = labels.map((l) => l.prayer).sort((a, b) =>
    Number(b === nextKey) - Number(a === nextKey) || PRAYER_ORDER.indexOf(b) - PRAYER_ORDER.indexOf(a));
  return (
    <View style={styles.projectionFrame} pointerEvents="none">
      {/* Prayer pills — each sits ON its line (centred on the line's anchor point), so the
          line reads straight through it: no leader to trace, and each prayer's pill rides
          its own distinct line, so Maghrib and Isha separate instead of stacking where the
          lines converge. No time (the line is just "where it is this prayer right now", so a
          clock time read as an adhan time); the colour of the name and the border ties it to
          its line. */}
      {labels.map((l) => (
        <PrayerPill
          key={`pill-${l.prayer}-${drawn.jumps}`}
          caption={caption}
          cityPoint={cityPoint}
          label={l}
          polylines={lines.find((line) => line.prayer === l.prayer)?.polylines ?? []}
          topInset={topInset}
          bottomInset={bottomInset}
          dockTravel={dockTravel}
          camera={camera}
          renderNow={renderNow}
          geometryNow={geometryNow}
          preview={preview}
          glide={glide}
          colors={c}
          scheme={scheme}
          isNext={l.prayer === nextKey}
          namesIn={namesIn}
          places={places}
          ahead={ahead.slice(0, ahead.indexOf(l.prayer))}
        />
      ))}

      {/* Names the dashed polar boundary the Skia layer draws — turns the "why do the
          lines stop here?" gap into a labelled phenomenon. */}
      {polarBoundary != null && (
        <PolarBoundaryLabel boundary={polarBoundary} camera={camera} scheme={scheme}
          headerBottom={headerBottom} bottomInset={bottomInset} dockTravel={dockTravel} namesIn={namesIn} />
      )}
    </View>
  );
}

/** The polar caption's margin to the screen's sides. Declared before the worklet that reads it. */
const CAPTION_SIDE = 16;

/** A whisper-quiet annotation sitting just above the polar boundary line: a tiny name +
 *  one-line reason, no chip/background, so it reads as a faint caption on the map rather
 *  than a UI element. Tells the user WHY the prayer lines stop at this latitude. */
function PolarBoundaryLabel({
  boundary,
  camera,
  scheme,
  headerBottom,
  bottomInset,
  dockTravel,
  namesIn,
}: {
  dockTravel?: SharedValue<number>;
  namesIn?: SharedValue<number>;
  bottomInset: number;
  headerBottom: number;
  boundary: PolarBoundary;
  camera: SharedValue<Camera>;
  scheme: ReturnType<typeof useActiveScheme>;
}) {
  const size = useSharedValue({ width: 0, height: 0 });
  const midnight = boundary.kind === 'midnight-sun';
  // The line's own hue, from the one table the Skia overlay paints the dashes from.
  const tint = polarBoundaryColorFor(boundary.kind, scheme).text;
  const name = midnight ? 'Midnattssol' : 'Polarnatt';
  const why = midnight ? 'solen går inte ner' : 'solen går inte upp';
  // Anchored over central Sweden (lon ~16), away from the prayer pills that cluster on
  // the sweeping lines further south.
  // A translate, not `left`/`top` — see `anchor` in the styles for why.
  const posStyle = useAnimatedStyle(() => {
    const cam = camera.get();
    const p = project(16, boundary.lat, cam);
    const { width, height } = size.get();
    // Beside the line wherever the map is, also when lon 16 is off screen (Kiruna, zoomed in).
    const left = Math.max(CAPTION_SIDE, Math.min(cam.width - width - CAPTION_SIDE, p.x - width / 2));
    // Below the line where the header leaves no room above it: all of Sweden, in midwinter.
    const above = p.y - 18 - height;
    const top = above >= headerBottom ? above : p.y + 10;
    const fits = width > 0 && height > 0 && p.y >= headerBottom
      && top + height <= cam.height - bottomInset - (dockTravel?.get() ?? 0);
    // Off screen as well as clear, or a screen reader still reads the hidden caption.
    return { opacity: fits ? namesIn?.get() ?? 1 : 0, transform: [{ translateX: left }, { translateY: fits ? top : OFF_SCREEN }] };
  });
  return (
    <Animated.View style={[styles.anchor, posStyle]}>
      <View style={styles.polarWrap} onLayout={({ nativeEvent: { layout: { width, height } } }) => size.set({ width, height })}>
        <Text style={[styles.polarName, { color: tint }]}>{name}</Text>
        <Text style={[styles.polarWhy, { color: tint }]}>{why}</Text>
      </View>
    </Animated.View>
  );
}

/** One prayer-line label pill. Split into its own component so each can hold a
 *  useAnimatedStyle hook (the active label set varies, so the projection can't live in
 *  a .map() in the parent body). Positioned on the UI thread against the live camera. */
function PrayerPill({
  caption,
  cityPoint,
  label,
  polylines,
  topInset,
  bottomInset,
  dockTravel,
  camera,
  renderNow,
  geometryNow,
  preview,
  glide,
  colors,
  scheme,
  isNext,
  namesIn,
  places,
  ahead,
}: {
  label: PrayerLineLabel;
  caption?: string;
  cityPoint?: readonly [number, number];
  polylines: PrayerLineData['polylines'];
  topInset: number;
  bottomInset: number;
  dockTravel?: SharedValue<number>;
  camera: SharedValue<Camera>;
  renderNow: SharedValue<number>;
  geometryNow: number;
  preview: boolean;
  glide: boolean;
  colors: Palette;
  scheme: ReturnType<typeof useActiveScheme>;
  isNext: boolean;
  namesIn?: SharedValue<number>;
  /** Where every pill on the map is, by prayer. */
  places: SharedValue<Partial<Record<PrayerKey, PillPlace>>>;
  /** The prayers whose pills this one gives way to. */
  ahead: PrayerKey[];
}) {
  // The pill wears its line's colour, and nothing else does the identifying: the border
  // takes the LINE hue and the label takes that same hue darkened just enough to be
  // legible as text (see prayerTextColorFor — the raw line colours fail contrast as small
  // text in light mode). There is no longer a coloured dot: the border and the word were
  // already saying "this line is Maghrib", so the dot was a third voice repeating them,
  // inside a chip deliberately kept as small as a map annotation can be.
  //
  // "Next" is weight and ring thickness ONLY. It used to also repaint the label brass,
  // which put a yellow word on Isha's indigo line — the same mismatch that had already
  // been fixed on the border. Emphasis should not cost a pill its identity.
  const hue = prayerColorFor(label.prayer, scheme);
  const textHue = prayerTextColorFor(label.prayer, scheme);
  const mercLines = projectedContour(polylines);
  const bounds = mercLines.map(segmentBounds);
  // A translate, not `left`/`top` — see `anchor` in the styles for why.
  // Projected through the drifted camera, so the pill sits on the line where Skia draws it
  // (see driftedCamera) rather than where the line was 0–45 s ago — ~550 px at z11.
  //
  // No dependency arrays on these worklets: Reanimated ignores them on native (and warns),
  // and its Babel plugin already re-creates a worklet when what it captures changes.
  const halfWidth = useSharedValue(caption ? 76 : 32);
  const height = useSharedValue(24);
  const placement = useDerivedValue(() => {
    const cam = driftedCamera(camera.get(), solarDrift(renderNow.get(), geometryNow, preview, glide));
    const anchor = project(label.lngLat[0], label.lngLat[1], cam);
    const pin = cityPoint && project(cityPoint[0], cityPoint[1], cam);
    // Follow the moving edge even during a half-open drag, without a React commit.
    const bottom = bottomInset + (dockTravel?.get() ?? 0);
    const clearance = pin && pin.y - 46 > topInset ? Math.max(bottom, cam.height - pin.y + 46) : bottom;
    const side = Math.max(caption ? 82 : 32, halfWidth.get());
    let p = visibleLineLabel(anchor, mercLines, cam, topInset, clearance, bounds, side);
    if (pin && caption && !insideLabelBand(p, cam, topInset, clearance, side)) {
      p = visibleLineLabel(anchor, mercLines, cam, Math.max(topInset, pin.y + 46), bottom, bounds, side);
    }
    return { x: p.x, y: p.y, half: halfWidth.get(), height: height.get(), shown: insideLabelBand(p, cam, topInset, bottom, side) };
  });
  const { prayer } = label;
  useAnimatedReaction(() => placement.get(), (place) => {
    places.modify((all) => {
      'worklet';
      all[prayer] = place;
      return all;
    });
  });
  const covering = useDerivedValue(() => {
    const own = placement.get(), all = places.get();
    return ahead.some((other) => {
      const there = all[other];
      return !!there?.shown && Math.abs(there.x - own.x) < there.half + own.half - PILL_AIR && Math.abs(there.y - own.y) < (there.height + own.height) / 2 + 2;
    });
  });
  const posStyle = useAnimatedStyle(() => {
    const p = placement.get();
    return { transform: [{ translateX: p.x }, { translateY: p.y }] };
  });
  // Hidden while no stretch of the line crosses the label band — otherwise the pill stood on
  // its raw anchor, which can be under the status bar or the dock. Its own opacity, on the
  // chip, so it never fights the arrival/leaving fade on the anchor view.
  const chipStyle = useAnimatedStyle(() => {
    const shown = placement.get().shown && !covering.get();
    // Keep the percentage transform that centres the chip on the contour.
    // Only change its layout offset when moving it out of accessibility range.
    return { opacity: shown ? namesIn?.get() ?? 1 : 0, top: shown ? 0 : OFF_SCREEN };
  });
  return (
    // Arrives and leaves with its line's 300 ms fade (PrayerLine), not as a cut. A scrub
    // shows exact frames, as the lines do; Reduce Motion skips layout animations itself.
    <Animated.View
      style={[styles.anchor, posStyle]}
      entering={preview && !glide ? undefined : PILL_FADE_IN}
      exiting={preview && !glide ? undefined : PILL_FADE_OUT}
    >
      <Animated.View
        onLayout={({ nativeEvent: { layout } }) => {
          halfWidth.set(Math.max(32, layout.width / 2 + 10));
          height.set(layout.height);
        }}
        style={[
          styles.pill,
          caption ? { flexDirection: 'column', paddingHorizontal: space.md, paddingVertical: 6 } : null,
          { backgroundColor: colors.pillSurface, borderColor: hue },
          isNext && styles.pillNext,
          chipStyle,
        ]}
      >
        <Text style={[styles.pillLabel, { color: textHue }, isNext && styles.pillLabelNext]}>
          {PRAYER_LABELS[label.prayer]}
        </Text>
        {caption && <Text style={[type.micro, { color: colors.inkMuted }]}>{caption}</Text>}
      </Animated.View>
    </Animated.View>
  );
}

const OFF_SCREEN = -10000;
/** A pill's place on the screen: its centre, its height, and half its width with 10 dp of air. */
interface PillPlace { x: number; y: number; half: number; height: number; shown: boolean }
/** The air counted in both halves, less the 4 dp two pills need between them. */
const PILL_AIR = 16;
const PILL_FADE_IN = FadeIn.duration(300);
const PILL_FADE_OUT = FadeOut.duration(300);

const styles = StyleSheet.create({
  // Camera frames move native boxes with transforms, keeping Yoga off the animation path.
  // Yoga positions absolute children in their containing view's direction.
  projectionFrame: { ...StyleSheet.absoluteFill, direction: 'ltr' },
  anchor: { position: 'absolute', start: 0, top: 0 },
  cityFrame: { maxWidth: '100%', padding: 2 },
  cityMark: { width: CITY_MARK, height: CITY_MARK, alignItems: 'center', justifyContent: 'center' },
  cityHalo: { ...StyleSheet.absoluteFill, borderRadius: CITY_MARK / 2, opacity: 0.22 },
  cityDot: { width: CITY_DOT, height: CITY_DOT, borderRadius: CITY_DOT / 2, borderWidth: 2 },
  cityName: { fontWeight: '700', fontSize: 14, textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 2, includeFontPadding: true },
  // A quiet map annotation, not a floating UI chip: compact, medium-weight, with only
  // a whisper of shadow. The prayer field is the hero — the pill just names a line.
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: radius.round,
    // Deliberately tight annotation geometry (a map label chip, not a UI button) —
    // off-scale on purpose so the pill stays compact against the prayer line.
    paddingVertical: 3,
    paddingHorizontal: 7,
    // Centre the pill on its computed point (RN supports % translate on 0.85/Fabric).
    transform: [{ translateX: '-50%' }, { translateY: '-50%' }],
    // The token's whisper-light annotation shadow (warm-palette shadow colour baked in).
    // Android draws an elevation's shadow under the whole chip, and a chip fading in or out let
    // it through: a grey lozenge before the name. A box shadow is only ever around it.
    ...Platform.select<ViewStyle>({
      android: { boxShadow: [{ offsetX: 0, offsetY: 1, blurRadius: 3, color: `${shadow.dot.shadowColor}33` }] },
      default: shadow.dot,
    }),
  },
  pillNext: { borderWidth: 1.5 },
  pillLabel: { ...type.micro },
  // Bold only — the colour stays the prayer's, so emphasis never costs identity.
  pillLabelNext: { fontWeight: '700' },
  // Faint map caption (no chip): centred on its anchor, sitting just above the boundary.
  polarWrap: { alignItems: 'center' },
  // Letter-spaced and all-quiet — a caption, not a label chip. Quiet through its ink, NOT
  // through its size: it was 9 pt over 8, smaller than any name the basemap itself prints
  // (10.5 at its least) and under every platform's floor for text, while its colour was
  // being tuned by APCA to be "a whisper that can be made out". A whisper nobody can read is
  // not one. The name is the `micro` tier now, the reason one point under it.
  polarName: { ...type.micro, fontWeight: '600', letterSpacing: 0.6 },
  polarWhy: { ...type.micro, fontSize: 10, letterSpacing: 0.2, opacity: 0.85 },
});

// Shared by the Skia overlay, map labels, timeline and prayer schedule.
import type { ColorSchemeName } from 'react-native';

import type { PrayerKey } from '@/lib/prayer-times';

import type { PolarBoundary } from './sun';

/** [r, g, b, a] with a in 0..1. */
export type RGBA = [number, number, number, number];

/** The five wash colour stops the SkSL shader composes per pixel. */
export interface WashStops {
  /** Midday — basemap untouched. */
  DAY: RGBA;
  /** Maghrib→Isha glow (dusk warmth). */
  DUSK_WARM: RGBA;
  /** Isha→Fajr (deep night). */
  NIGHT: RGBA;
  /** Fajr→sunrise (cool dawn). */
  DAWN_COOL: RGBA;
  /** Champagne light just below the morning horizon. */
  DAWN_WARM: RGBA;
}

// The wash sits above the entire basemap, including labels. Keep enough of the
// underlying ink and coastline visible even at the deepest point of the night.
export const washStopsLight: WashStops = {
  DAY: [255, 255, 255, 0],
  DUSK_WARM: [210, 91, 67, 0.4],
  NIGHT: [34, 49, 142, 0.47],
  DAWN_COOL: [102, 119, 204, 0.42],
  DAWN_WARM: [243, 181, 84, 0.36],
};

// Slate land already has low luminance. A lighter tint preserves the difference
// between land and water and leaves headroom for the luminous prayer lines.
export const washStopsDark: WashStops = {
  DAY: [255, 255, 255, 0],
  DUSK_WARM: [244, 106, 79, 0.24],
  NIGHT: [12, 18, 68, 0.32],
  DAWN_COOL: [145, 153, 241, 0.25],
  DAWN_WARM: [255, 186, 69, 0.23],
};

// The day slider's track (lib/solar/sky-track): the wash's hues, solid, and tuned to be read as
// a line on the dock's card instead of a veil on the map. Day is the map's own water.
export const SKY_TRACK_STOPS: Record<'light' | 'dark', WashStops> = {
  light: {
    DAY: [168, 201, 224, 1],
    DUSK_WARM: [222, 118, 92, 1],
    NIGHT: [74, 88, 164, 1],
    DAWN_COOL: [136, 149, 216, 1],
    DAWN_WARM: [243, 188, 100, 1],
  },
  dark: {
    DAY: [122, 162, 194, 1],
    DUSK_WARM: [232, 116, 92, 1],
    NIGHT: [62, 74, 146, 1],
    DAWN_COOL: [134, 143, 222, 1],
    DAWN_WARM: [246, 190, 98, 1],
  },
};

/** How much of the track's sky shows where the thumb has been, and where it has not. */
export const SKY_TRACK_OPACITY = {
  light: { past: 1, ahead: 0.42 },
  dark: { past: 1, ahead: 0.4 },
} as const;

/** Pick the wash stops for an OS appearance. */
export function washStopsFor(scheme: ColorSchemeName): WashStops {
  return scheme === 'dark' ? washStopsDark : washStopsLight;
}

export interface PrayerColors {
  light: string;
  dark: string;
}

export const PRAYER_COLORS: Record<PrayerKey, PrayerColors> = {
  fajr: { light: '#5969a5', dark: '#b6bcff' },
  sunrise: { light: '#ab7319', dark: '#f6d18a' },
  dhuhr: { light: '#88795e', dark: '#d6cdb8' },
  asr: { light: '#b46e3d', dark: '#e9ad77' },
  maghrib: { light: '#bd5946', dark: '#ff9f88' },
  isha: { light: '#304675', dark: '#91abec' },
};

// A narrow casing keeps the ink distinct at twilight and over water.
// Only the next prayer gets a blurred glow, behind the casing.
export const PRAYER_STROKES = {
  light: { edge: '#fffdf8', edgeOpacity: 0.95, nextGlow: 0.26, pulse: 0.12, wake: 0.2 },
  dark: { edge: '#0b1525', edgeOpacity: 0.38, nextGlow: 0.16, pulse: 0.08, wake: 0.17 },
} as const;

// The pale track needs a stronger pip to keep the upcoming prayers visible.
export const FUTURE_MARK_OPACITY = { light: 0.9, dark: 0.74 } as const;

export const DOCK_TINT_OPACITY = { collapsed: 0.86, expanded: 0.97 } as const;

// Tune small type independently of the strokes. These hues also have to work
// on the sky-tinted dock and its brass next-prayer highlight.
export const PRAYER_TEXT_COLORS: Record<PrayerKey, PrayerColors> = {
  fajr: { light: '#505e99', dark: '#b9bfff' },
  sunrise: { light: '#835610', dark: '#e3bd78' },
  dhuhr: { light: '#6b604b', dark: '#ccc2a8' },
  asr: { light: '#914e26', dark: '#f2b587' },
  maghrib: { light: '#a34334', dark: '#ffac9a' },
  isha: { light: '#304675', dark: '#a7c0ff' },
};

export function prayerColorFor(prayer: PrayerKey, scheme: ColorSchemeName): string {
  return PRAYER_COLORS[prayer][scheme];
}

export function prayerTextColorFor(prayer: PrayerKey, scheme: ColorSchemeName): string {
  return PRAYER_TEXT_COLORS[prayer][scheme];
}

/**
 * The polar daylight boundary's colours: the dashed line the Skia overlay draws at the
 * latitude past which the four polar prayers cease to exist, and the caption the marker
 * layer sets just above it ("Midnattssol · solen går inte ner"). Warm gold for the midnight
 * sun, cool blue for the polar night — each phenomenon's own light.
 *
 * ONE table for the line and its caption, because they were two. The line's rgb lived in
 * SolarSkiaOverlay and the caption's rgba in MapMarkersOverlay, as literals, and nothing held
 * a retune of one to the other: the two files could disagree about what colour "polar night"
 * is and no test would say so. The caption is the line's hue a step deeper (light) or
 * brighter (dark), as small text over the basemap has to be — the same relation
 * PRAYER_TEXT_COLORS has to PRAYER_COLORS. palette.test.ts pins both halves.
 */
export interface PolarBoundaryColors {
  /** The dashed line's hue as an rgb triplet — painted at `lineAlpha` through the middle of
   *  the screen and faded to alpha 0 at its edges, which is why it is not a finished colour. */
  line: [number, number, number];
  lineAlpha: number;
  /** The caption's finished colour. */
  text: string;
}

export const POLAR_BOUNDARY_COLORS: Record<
  PolarBoundary['kind'],
  { light: PolarBoundaryColors; dark: PolarBoundaryColors }
> = {
  'midnight-sun': {
    light: { line: [150, 108, 34], lineAlpha: 0.42, text: 'rgba(120,86,24,0.78)' },
    // Caption alphas in dark were 0.62 / 0.66 and measured Lc 45 / 41 over the navy land —
    // the polar-night one under APCA's floor for anything meant to be read at all. Lifted
    // to sit together near Lc 50: still a whisper next to the light captions' 55 / 62, but
    // a whisper that can be made out. Measured by palette.test.ts as composited, at alpha.
    dark: { line: [255, 224, 168], lineAlpha: 0.34, text: 'rgba(255,224,168,0.70)' },
  },
  'polar-night': {
    light: { line: [56, 92, 150], lineAlpha: 0.42, text: 'rgba(48,80,134,0.82)' },
    dark: { line: [150, 196, 255], lineAlpha: 0.34, text: 'rgba(170,206,255,0.76)' },
  },
};

/** The boundary's line and caption colours for a phenomenon and the active appearance. */
export function polarBoundaryColorFor(
  kind: PolarBoundary['kind'],
  scheme: ColorSchemeName,
): PolarBoundaryColors {
  const pair = POLAR_BOUNDARY_COLORS[kind];
  return scheme === 'dark' ? pair.dark : pair.light;
}

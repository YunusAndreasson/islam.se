// Sample the solar wash once at the selected place. The dock, navigation,
// calendar and location cards share this tint even over different patches
// of the map. Only their surface changes. The selected theme owns the ink,
// accents and brass throughout the day.
import type { ColorSchemeName } from 'react-native';

import { basemapGroundFor } from '@/lib/map/nordicStyle';
import { washColorAt } from '@/components/map/skia/washColor';
import { washStopsFor } from '@/lib/solar/palette';
import { sunPositionDeg } from '@/lib/solar/sun';
import type { TwilightEdges } from '@/lib/solar/twilight';

// Lift the light land to ivory, restoring a little of the ground's colour
// after blending toward white. In dark mode the slate land is the anchor.
const LIFT: Record<'light' | 'dark', number> = { light: 0.87, dark: 0 };
const CAST: Record<'light' | 'dark', number> = { light: 0.5, dark: 0 };

// Keep the card close to the brightness its ink and brass were tuned for.
// Dampen colour separately so sunrise stays ivory and sunset stays navy.
const LUMA_DRIFT: Record<'light' | 'dark', number> = { light: 0.28, dark: 0.15 };
const CHROMA_KEEP: Record<'light' | 'dark', number> = { light: 0.72, dark: 0.38 };

export interface SkyChrome {
  /** The shared tint, also used with an animated opacity by the dock. */
  surface: string;
  /** Translucent variant for floating cards. */
  cardGlass: string;
}

const clamp255 = (x: number): number => (x < 0 ? 0 : x > 255 ? 255 : Math.round(x));

/** The card raised off a ground: lifted toward white, then handed back {@link CAST} of the
 *  cast the lift bleached out. Unrounded — the quantiser needs the real value. */
function cardFromGround(
  ground: [number, number, number],
  scheme: Extract<ColorSchemeName, 'light' | 'dark'>,
): [number, number, number] {
  const t = LIFT[scheme];
  const k = CAST[scheme];
  const mean = (ground[0] + ground[1] + ground[2]) / 3;
  return ground.map((v) => v + (255 - v) * t + (v - mean) * k) as [number, number, number];
}

function parseHex(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

const toHex = (c: number): string => c.toString(16).padStart(2, '0');

/**
 * Quantised to 4 levels per channel ON PURPOSE.
 *
 * The sky moves continuously, and every consumer of this value is a React component — the
 * dock included, which is the most expensive render on the screen. Scrubbing the timeline
 * would otherwise hand them a new colour object on every step of the drag. Rounding to a
 * step no eye can see on a glass card collapses that to a handful of distinct values across
 * a whole day, so the memo downstream actually holds.
 *
 * ⚠️ ANCHORED ON THE THEME'S OWN DAYLIGHT CARD, not on 0. A bare `round(v / 4) * 4` moved the
 * dark card off its land (`#1d2233` → `#1c2434`) and broke the one rule this module exists to
 * keep — the grid simply didn't happen to have a point there. Measuring the grid FROM the
 * daylight card means noon lands on that card exactly, in both themes, and every other hour
 * still snaps to a stable step.
 */
const QUANTISE = 4;
const quantise = (c: number, anchor: number): number =>
  anchor + Math.round((c - anchor) / QUANTISE) * QUANTISE;

/** The card over UNDROWNED land — midday, when the wash is fully transparent. This is the
 *  value the palette's `surface` token was hand-picked as, and the grid every other hour is
 *  measured from. */
const DAYLIGHT_CARD: Record<'light' | 'dark', [number, number, number]> = {
  light: cardFromGround(parseHex(basemapGroundFor('light')), 'light').map(clamp255) as [
    number,
    number,
    number,
  ],
  dark: cardFromGround(parseHex(basemapGroundFor('dark')), 'dark').map(clamp255) as [
    number,
    number,
    number,
  ],
};

/**
 * The card colour for a sky: the wash at (altitude, hour angle) composited over the basemap
 * land, then lifted toward white by the theme's own card-to-ground distance.
 *
 * Straight alpha, because that is the only compositing the real thing has: the Skia wash is a
 * sibling native view above MapLibre, so the OS blends it over the basemap exactly this way.
 * Matching it here is what makes the card the same material as what it sits on.
 */
export function skyChromeFor(
  scheme: Extract<ColorSchemeName, 'light' | 'dark'>,
  altDeg: number,
  haDeg: number,
  edges?: TwilightEdges,
): SkyChrome {
  const [lr, lg, lb] = parseHex(basemapGroundFor(scheme));
  const [wr, wg, wb, wa] = washColorAt(altDeg, haDeg, washStopsFor(scheme), edges);

  // Ground the reader is actually looking at: land under this much wash.
  const ground: [number, number, number] = [
    wr * wa + lr * (1 - wa),
    wg * wa + lg * (1 - wa),
    wb * wa + lb * (1 - wa),
  ];

  const card = cardFromGround(ground, scheme);
  const anchor = DAYLIGHT_CARD[scheme];

  // Hold the brightness near the anchor the ink was calibrated against, and let the colour
  // travel. Deviations from the card's own mean survive intact, so only the lightness moves.
  const anchorMean = (anchor[0] + anchor[1] + anchor[2]) / 3;
  const cardMean = (card[0] + card[1] + card[2]) / 3;
  const targetMean = anchorMean + (cardMean - anchorMean) * LUMA_DRIFT[scheme];
  // Both damped TOWARD THE ANCHOR, never toward grey or black: the daylight card's own cast is
  // the resting state, and what is damped is how far the sky is allowed to pull away from it.
  // Measured from grey instead, a `CHROMA_KEEP` below 1 desaturated even the anchor — at noon
  // the dark card came out #22242c instead of its land, breaking the one rule this module has.
  const k = CHROMA_KEEP[scheme];
  const held = card.map((v, i) => {
    const anchorDev = (anchor[i] as number) - anchorMean;
    const cardDev = v - cardMean;
    return targetMean + anchorDev + (cardDev - anchorDev) * k;
  });

  const [r, g, b] = held.map((v, i) => clamp255(quantise(v, anchor[i] as number))) as [
    number,
    number,
    number,
  ];

  return {
    surface: `#${toHex(r)}${toHex(g)}${toHex(b)}`,
    cardGlass: `rgba(${r}, ${g}, ${b}, 0.90)`,
  };
}

/** {@link skyChromeFor} for a place and instant, with the map's own twilight there. */
export function skyChromeAt(
  scheme: Extract<ColorSchemeName, 'light' | 'dark'>,
  latDeg: number,
  lonDeg: number,
  at: Date,
  edges?: TwilightEdges,
): SkyChrome {
  const { altDeg, haDeg } = sunPositionDeg(latDeg, lonDeg, at);
  return skyChromeFor(scheme, altDeg, haDeg, edges);
}

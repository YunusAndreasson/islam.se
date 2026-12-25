import { describe, expect, it } from '@jest/globals';

import { washColorAt } from '@/components/map/skia/washColor';
import { basemapGroundFor, nordicMapStyleFor } from '@/lib/map/nordicStyle';
import { PRAYER_ORDER } from '@/lib/prayer-times';
import { wcagContrast } from '@/test-utils/contrast';
import { darkPalette, lightPalette } from '@/theme/tokens';

import {
  DOCK_TINT_OPACITY,
  FUTURE_MARK_OPACITY,
  PRAYER_STROKES,
  prayerColorFor,
  prayerTextColorFor,
  washStopsFor,
} from './palette';
import { skyChromeFor } from './sky-chrome';
import { sunPositionDeg } from './sun';
import { dayPart, edgesForPlace, type TwilightEdges } from './twilight';
import { DEFAULT_SETTINGS } from '@/lib/settings/types';
import { startOfZoneDay, zoneDayLength } from '@/lib/zone-time';

function hex(channels: number[]) {
  return '#' + channels.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
}

// Composite in display order. MapLibre text sits below the wash, Skia lines
// above it, and the translucent dock on top of the map.
function over(fg: string, bg: string, opacity = 1): string {
  if (fg.startsWith('rgba(')) {
    const [r, g, b, a] = fg.slice(5, -1).split(',').map(Number);
    return over(hex([r!, g!, b!]), bg, a);
  }
  const channel = (color: string, i: number) => parseInt(color.slice(i, i + 2), 16);
  return hex([1, 3, 5].map((i) => channel(fg, i) * opacity + channel(bg, i) * (1 - opacity)));
}

const cities = [
  { name: 'Malmö', lat: 55.61, lon: 13.00 },
  { name: 'Stockholm', lat: 59.33, lon: 18.07 },
  { name: 'Kiruna', lat: 67.86, lon: 20.23 },
];

describe.each(['light', 'dark'] as const)('%s map contrast', (scheme) => {
  const palette = scheme === 'light' ? lightPalette : darkPalette;
  const { edge, edgeOpacity, nextGlow, pulse } = PRAYER_STROKES[scheme];
  const layers = nordicMapStyleFor(scheme).layers;
  function paint(id: string, property: string): string {
    const layer = layers.find((l) => l.id === id);
    const value = (layer?.paint as Record<string, unknown> | undefined)?.[property];
    if (typeof value !== 'string') throw new Error(`Missing colour for ${id} ${property}`);
    return value;
  }
  const land = basemapGroundFor(scheme);
  const water = paint('water', 'fill-color');
  const terrain = ['wood', 'park', 'urban', 'wetland', 'glacier'].map((id) =>
    over(paint(id, 'fill-color'), land),
  );
  function finalOpacity(id: string, property: string) {
    const layer = layers.find(l => l.id === id);
    const stops = (layer?.paint as Record<string, unknown> | undefined)?.[property];
    if (!Array.isArray(stops) || typeof stops.at(-1) !== 'number') throw new Error(`Missing opacity for ${id}`);
    return stops.at(-1) as number;
  }
  const buildings = over(paint('buildings', 'fill-color'), over(paint('urban', 'fill-color'), land),
    finalOpacity('buildings', 'fill-opacity'));
  const grounds = [land, water, ...terrain, buildings];
  const streetOpacity = finalOpacity('street_names', 'text-opacity');
  const streetInk = paint('street_names', 'text-color');
  const streetHalo = paint('street_names', 'text-halo-color');
  const seaInk = paint('water_name', 'text-color');
  const seaHalo = over(paint('water_name', 'text-halo-color'), water);
  const ink = paint('label_city', 'text-color');
  const halo = paint('label_city', 'text-halo-color');

  it.each(cities)('keeps the lines and labels visible through summer and winter in $name', ({ lat, lon }) => {
    const samples = new Map<string, { wash: string; alpha: number; surface: string }>();
    function sample(alt: number, ha: number, edges?: TwilightEdges) {
      const [r, g, b, alpha] = washColorAt(alt, ha, washStopsFor(scheme), edges);
      const wash = hex([r, g, b]);
      const { surface } = skyChromeFor(scheme, alt, ha, edges);
      samples.set(`${wash}/${alpha}/${surface}`, { wash, alpha, surface });
    }

    // Under the map's own twilight, which in June has its night at a few degrees.
    for (const month of [4, 5, 11]) {
      const day = startOfZoneDay(Date.UTC(2026, month, 21, 12));
      const edges = edgesForPlace(lat, day, zoneDayLength(day), dayPart(12 * 3_600_000), DEFAULT_SETTINGS);
      for (let minute = 0; minute < 1440; minute += 10) {
        const { altDeg, haDeg } = sunPositionDeg(lat, lon, new Date(day + minute * 60_000));
        sample(altDeg, haDeg, edges);
      }
    }
    // A ten-minute step can miss the most saturated part of the horizon.
    for (const alt of [-0.833, -1.15, -1.9, -3.8, -7, -10, -16.5]) {
      sample(alt, -90);
      sample(alt, 90);
    }

    let city = Infinity;
    let street = Infinity;
    let sea = Infinity;
    let line = Infinity;
    let name = Infinity;
    let brass = Infinity;
    let dot = Infinity;
    for (const { wash, alpha, surface } of samples.values()) {
      const washed = (color: string) => over(wash, color, alpha);
      sea = Math.min(sea, wcagContrast(washed(seaInk), washed(seaHalo)));
      for (const ground of grounds) {
        const map = washed(ground);
        const collapsed = over(surface, map, DOCK_TINT_OPACITY.collapsed);
        const expanded = over(surface, map, DOCK_TINT_OPACITY.expanded);
        const track = over(palette.track, collapsed);
        const opacity = FUTURE_MARK_OPACITY[scheme];
        const rim = over(palette.surface, track, opacity);
        // At z15 the street names have finished fading in.
        street = Math.min(street, wcagContrast(washed(over(streetInk, ground, streetOpacity)), washed(over(streetHalo, ground))));
        city = Math.min(city, wcagContrast(washed(ink), washed(over(halo, ground))));
        brass = Math.min(brass, wcagContrast(palette.highlightText, collapsed));
        for (const prayer of PRAYER_ORDER) {
          const core = prayerColorFor(prayer, scheme);
          // Full peak glow is a conservative bound on the actual Gaussian blur.
          const behind = over(core, map, nextGlow + pulse);
          line = Math.min(line, wcagContrast(core, over(edge, behind, edgeOpacity)));
          name = Math.min(name, wcagContrast(prayerTextColorFor(prayer, scheme), expanded));
          dot = Math.min(dot, wcagContrast(over(core, track, opacity), rim));
        }
      }
    }
    expect(sea).toBeGreaterThanOrEqual(4.5);
    expect(city).toBeGreaterThanOrEqual(4.5);
    expect(street).toBeGreaterThanOrEqual(4.5);
    expect(brass).toBeGreaterThanOrEqual(4.5);
    expect(name).toBeGreaterThanOrEqual(4.5);
    expect(line).toBeGreaterThanOrEqual(3);
    expect(dot).toBeGreaterThanOrEqual(3);
  });
});

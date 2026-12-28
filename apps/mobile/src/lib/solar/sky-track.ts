// The day slider's own sky: night, dawn, day, dusk and night again as they fall at the
// reader's place, so the track shows the same light the map does at the hour under the thumb.
//
// The colours come from the map wash's own function (washColorAt), only with solid stops: the
// wash is a veil over land and water, and a 6 dp track has nothing underneath to tint.
import type { ColorSchemeName } from 'react-native';

import { washColorAt } from '@/components/map/skia/washColor';
import type { LatLng } from '@/lib/prayer-times';
import { type RGBA, SKY_TRACK_STOPS } from '@/lib/solar/palette';
import { sunPositionDeg } from '@/lib/solar/sun';
import type { TwilightEdges } from '@/lib/solar/twilight';

/** Steps along the track. Even in TRACK space, which is finest around the prayers, and that is
 *  where the light changes: dawn begins at Fajr and dusk ends at ʿIshāʾ. At 48 a step is about
 *  7 dp, and the gradient fills in between. */
const STEPS = 48;

export interface SkyStop {
  color: string;
  /** Position along the track, in percent. */
  positions: [`${number}%`];
}

/** One colour of the sky, solid: the veil's opacity becomes the mix with full daylight. */
function solid([r, g, b, a]: RGBA, [dr, dg, db]: RGBA): string {
  const mix = (c: number, day: number) => Math.round(day + (c - day) * a);
  return `rgb(${mix(r, dr)}, ${mix(g, dg)}, ${mix(b, db)})`;
}

/** The viewed day's sky as gradient stops along the track. `toTime` is the slider's own axis
 *  (lib/timeline-warp), so a colour sits under the thumb at exactly the hour it belongs to.
 *  `edges` are the map's at the same place, so the track turns red and blue where the map does. */
export function skyTrack(
  scheme: ColorSchemeName,
  coords: LatLng,
  dayStart: number,
  dayLength: number,
  toTime: (track: number) => number,
  edges?: TwilightEdges,
): SkyStop[] {
  const stops = SKY_TRACK_STOPS[scheme === 'dark' ? 'dark' : 'light'];
  return Array.from({ length: STEPS + 1 }, (_, i) => {
    const track = i / STEPS;
    const at = new Date(dayStart + toTime(track) * dayLength);
    const { altDeg, haDeg } = sunPositionDeg(coords.latitude, coords.longitude, at);
    return {
      color: solid(washColorAt(altDeg, haDeg, stops, edges), stops.DAY),
      positions: [`${Number((track * 100).toFixed(2))}%`],
    };
  });
}

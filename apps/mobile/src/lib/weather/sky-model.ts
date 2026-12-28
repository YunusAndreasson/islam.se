// The colour of the sky at an instant, and where the Sun is in it.
//
// One function for the scene at the top of the weather screen and for the ribbon along the
// day strip, so the two never disagree about when dusk is.
//
// ⚠️ NIGHT BEGINS AT THE READER'S OWN FAJR AND ʿISHĀʾ ANGLES. Twilight is the thing those
// two prayers are defined by: Fajr enters when the first light spreads along the horizon and
// ʿIshāʾ when the last of it has gone. So the gradient reaches full night exactly at the
// depression angle the chosen method uses — 18° for most, 15° for some — and the sky on
// this screen turns at the minute the timetable says it does. In a Swedish June the Sun
// never gets that far down, the sky here never reaches night either, and that is not a bug:
// it is the reason those nights need a rule at all.
import { solarParams, sunPositionDeg } from '@/lib/solar/sun';
import { hexToLab, labToHex, mixLab, type Lab } from '@/theme/oklab';
import { sky } from '@/theme/weather';

import { phenomena } from './forecast';

type Pair = readonly [Lab, Lab];
const pair = ([zenith, horizon]: string[]): Pair => [hexToLab(zenith!), hexToLab(horizon!)];
const mixPair = (a: Pair, b: Pair, t: number): Pair => [mixLab(a[0], b[0], t), mixLab(a[1], b[1], t)];

const CLEAR = {
  night: pair(sky.clear.night),
  civil: { morning: pair(sky.clear.civil.morning), evening: pair(sky.clear.civil.evening) },
  horizon: { morning: pair(sky.clear.horizon.morning), evening: pair(sky.clear.horizon.evening) },
  low: { morning: pair(sky.clear.low.morning), evening: pair(sky.clear.low.evening) },
  day: pair(sky.clear.day),
};
const OVERCAST = { night: pair(sky.overcast.night), twilight: pair(sky.overcast.twilight), day: pair(sky.overcast.day) };
const THUNDER = pair(sky.thunder);

const clamp = (n: number, low = 0, high = 1) => Math.min(high, Math.max(low, n));
const ramp = (n: number, from: number, to: number) => clamp((n - from) / (to - from));

export type SkyInput = {
  /** Sun altitude, degrees. */
  altitude: number;
  /** Negative before solar noon. */
  hourAngle: number;
  /** Oktas, 0–8. Unknown is treated as what the symbol implies. */
  cloud?: number;
  /** SMHI symbol; a covered-sky symbol overrules a thin cloud reading. */
  code?: number;
  /** The depression angles the reader's method uses for Fajr and ʿIshāʾ. */
  fajrAngle?: number;
  ishaAngle?: number;
};

export type Sky = {
  zenith: string;
  horizon: string;
  /** How much of the sky is covered, 0–1, after the symbol has had its say. */
  cover: number;
  /** How visible the stars are, 0–1. */
  stars: number;
};

function clear(altitude: number, morning: boolean, nightAt: number): Pair {
  const side = morning ? 'morning' : 'evening';
  if (altitude >= 18) return CLEAR.day;
  if (altitude >= 6) return mixPair(CLEAR.low[side], CLEAR.day, ramp(altitude, 6, 18));
  if (altitude >= 0) return mixPair(CLEAR.horizon[side], CLEAR.low[side], ramp(altitude, 0, 6));
  if (altitude >= -6) return mixPair(CLEAR.civil[side], CLEAR.horizon[side], ramp(altitude, -6, 0));
  return mixPair(CLEAR.night, CLEAR.civil[side], ramp(altitude, -nightAt, -6));
}

export function skyAt({ altitude, hourAngle, cloud, code = 1, fajrAngle = 18, ishaAngle = 18 }: SkyInput): Sky {
  const morning = hourAngle < 0;
  // A method that times ʿIshāʾ by the clock gives no angle; twilight still ends somewhere.
  const nightAt = clamp(morning ? fajrAngle : ishaAngle, 10, 20);
  const p = phenomena(code);
  // "Molnigt" and worse are a covered sky whatever the oktas of the nearest cell say.
  const implied = p.thunder || p.falling || p.fog ? 1 : code >= 6 ? 1 : code === 5 ? 0.8 : 0;
  const cover = Math.max(implied, clamp((cloud ?? (code >= 3 ? 4 : 0)) / 8) ** 1.4 * 0.9);
  const light = ramp(altitude, -8, 6);
  const dark = ramp(-altitude, 6, nightAt);
  const grey = p.thunder ? THUNDER
    : dark > 0 ? mixPair(OVERCAST.twilight, OVERCAST.night, dark) : mixPair(OVERCAST.twilight, OVERCAST.day, light);
  const [zenith, horizon] = mixPair(clear(altitude, morning, nightAt), grey, cover);
  return {
    zenith: labToHex(zenith), horizon: labToHex(horizon), cover,
    stars: ramp(-altitude, 6, 12) * (1 - cover),
  };
}

/** One colour for a thin band: the sky a little below the middle, where it is most itself. */
export function skyBand(input: SkyInput): string {
  const s = skyAt(input);
  // Around sunrise and sunset the colour is at the horizon; in daylight it is overhead.
  const overhead = 0.3 + ramp(input.altitude, -6, 12) * 0.4 + ramp(-input.altitude, 6, 14) * 0.4;
  return labToHex(mixLab(hexToLab(s.horizon), hexToLab(s.zenith), clamp(overhead)));
}

/** Sun altitude, hour angle and azimuth (from north, clockwise), in degrees. */
export function sunAt(latitude: number, longitude: number, time: number) {
  const date = new Date(time);
  const { altDeg, haDeg } = sunPositionDeg(latitude, longitude, date);
  const { declRad } = solarParams(date);
  const lat = latitude * Math.PI / 180;
  const ha = haDeg * Math.PI / 180;
  const azimuth = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(lat) - Math.tan(declRad) * Math.cos(lat)) * 180 / Math.PI + 180;
  return { altitude: altDeg, hourAngle: haDeg, azimuth };
}

/**
 * Where a body at this azimuth sits across a scene that looks SOUTH: east at the left
 * edge, west at the right. A Swedish midsummer Sun rises and sets well north of that, so
 * the ends are held inside the frame rather than let it leave by the side.
 */
export function across(azimuth: number): number {
  return clamp((azimuth - 90) / 180, 0.08, 0.92);
}

// Where the twilight wash changes colour: ON the prayer lines.
//
// The wash is painted by how far the sun is below the horizon, and the lines by when each prayer
// begins. The two say the same thing in different units, and left to themselves they disagreed.
// The wash began at the geometric horizon while Maghrib waits for the disc to be gone and, in the
// default method, seven minutes more: the red lay 60–90 dp ahead of the line it belongs to, and as
// far past Shurūq's. The night's blue was complete at 10°, hours before a winter ʿIshāʾ at 17°, and
// came long after ʿIshāʾ in May, when the prayer is set by a share of the night.
//
// So the wash is told, for every latitude, how deep the sun is at the four lines that bound the
// night: Maghrib and ʿIshāʾ in the evening, Shurūq and Fajr in the morning. They are read off the
// lattice the lines are drawn from. Whatever moves a line (the method, a rule for bright nights,
// the reader's own minutes) therefore moves the colour with it, and nothing here knows why.
import { mercY } from '@/lib/map/projection';
import { computeLineTimes } from '@/lib/prayer-times';
import type { PrayerSettings } from '@/lib/settings/types';
import { zonePrayerDate } from '@/lib/zone-time';
import { lineEnds, type PointTimes, REFERENCE_LON, type SolarGrid } from './field';
import { lineGridSettings } from './grid-cache';
import { type SolarParams, solarParams, sunPositionFrom } from './sun';

/** The sun's depression, in degrees, at Maghrib, ʿIshāʾ, Shurūq and Fajr. */
export type TwilightEdges = readonly [maghrib: number, isha: number, sunrise: number, fajr: number];

/** The sky's own edges, for a wash with no lines to agree with. */
export const PLAIN_EDGES: TwilightEdges = [0.833, 17, 0.833, 18];

/** The day's sun, and where the wash changes colour at each of {@link EDGE_NODES} latitudes. */
export interface Twilight {
  eotMin: number;
  sinDecl: number;
  cosDecl: number;
  /** Four numbers per node (see TwilightEdges), from south to north. */
  edges: readonly number[];
}

// The nodes are even in Mercator y, so the shader finds its own from a pixel's y with no
// trigonometry: close together over the Nordic countries, where twilight changes with every
// degree, and coarse south of them. Beyond either end the last node holds.
const COARSE = 8;
const FINE = 24;
export const EDGE_NODES = COARSE + FINE + 1;
const SOUTH_Y = mercY(30);
export const EDGE_SPLIT_Y = mercY(54);
export const EDGE_COARSE_STEP = (SOUTH_Y - EDGE_SPLIT_Y) / COARSE;
export const EDGE_FINE_STEP = (EDGE_SPLIT_Y - mercY(74)) / FINE;
export const EDGE_COARSE = COARSE;

const nodeY = (k: number): number =>
  k <= COARSE ? SOUTH_Y - k * EDGE_COARSE_STEP : EDGE_SPLIT_Y - (k - COARSE) * EDGE_FINE_STEP;

/** The wash's edges at a latitude: what the shader reads for a pixel there. */
export function edgesAt({ edges }: Twilight, lat: number): TwilightEdges {
  const y = mercY(lat);
  const at = y < EDGE_SPLIT_Y ? COARSE + (EDGE_SPLIT_Y - y) / EDGE_FINE_STEP : COARSE - (y - EDGE_SPLIT_Y) / EDGE_COARSE_STEP;
  const u = Math.max(0, Math.min(EDGE_NODES - 1.001, at));
  const k = Math.floor(u), t = u - k;
  const edge = (i: number): number => edges[k * 4 + i]! * (1 - t) + edges[k * 4 + 4 + i]! * t;
  return [edge(0), edge(1), edge(2), edge(3)];
}

/** What a line's edge may be. The reader can move a prayer by many minutes, and the wash must
 *  still have a horizon to begin at and a dusk between that and the night. */
const HORIZON_RANGE = [-3, 8] as const;
const DEEPEST_NIGHT = 20;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Which evening and which morning the hour lies nearest: before dawn the evening on the map is
 *  yesterday's, and late at night the morning is tomorrow's. */
export type DayPart = 'early' | 'day' | 'late';
const HOUR_MS = 3_600_000;
export const dayPart = (sinceMidnight: number): DayPart =>
  sinceMidnight < 6 * HOUR_MS ? 'early' : sinceMidnight > 18 * HOUR_MS ? 'late' : 'day';

/** How deep the sun is at `at` (ms epoch), for an evening (1) or a morning (−1) prayer. */
function depth(lat: number, lon: number, at: number, side: 1 | -1, { declRad, eotMin }: SolarParams): number {
  if (Number.isNaN(at)) return Number.NaN;
  const utcMin = (((at / 60_000) % 1440) + 1440) % 1440;
  const { altDeg, haDeg } = sunPositionFrom(lat, lon, utcMin, declRad, eotMin);
  // An ʿIshāʾ after the middle of the night (a fixed wait in June), or a Fajr before it: the
  // sun is on its way up again, and the night's colour is due by the time it stands lowest.
  if (Math.abs(haDeg) > 90 && Math.sign(haDeg) !== side) return 90 - Math.abs(lat + (declRad * 180) / Math.PI);
  return -altDeg;
}

/**
 * The edges at one place, from the evening's times and the morning's. Where the lines have ended
 * the wash goes on with the night it had just south of there (`last`): through the polar night
 * there is still a dusk and a night to colour. Under the midnight sun there is neither.
 */
function edgesFrom(
  lat: number, lon: number, evening: Pick<PointTimes, 'maghrib' | 'isha'>,
  morning: Pick<PointTimes, 'sunrise' | 'fajr'>, sun: SolarParams, last: TwilightEdges,
): TwilightEdges {
  const side = (horizonAt: number, nightAt: number, way: 1 | -1, held: number): [number, number] => {
    const horizon = depth(lat, lon, horizonAt, way, sun);
    if (Number.isNaN(horizon)) return [0.833, sun.declRad < 0 ? held : 0.833];
    const from = clamp(horizon, HORIZON_RANGE[0], HORIZON_RANGE[1]);
    const night = depth(lat, lon, nightAt, way, sun);
    return [from, Number.isNaN(night) ? from : clamp(night, from, DEEPEST_NIGHT)];
  };
  return [...side(evening.maghrib, evening.isha, 1, last[1]), ...side(morning.sunrise, morning.fajr, -1, last[3])];
}

/**
 * The map's edges at one latitude without the map: for the cards and the slider, which are on
 * screen before the lattice is built and must not change colour when it is.
 */
export function edgesForPlace(
  lat: number, dayStart: number, dayLength: number, part: DayPart, settings: PrayerSettings,
): TwilightEdges {
  const lines = lineGridSettings(settings);
  const sun = solarParams(new Date(dayStart + dayLength / 2));
  const at = (latitude: number, last: TwilightEdges): TwilightEdges => {
    const day = (offset: number): PointTimes => {
      const t = computeLineTimes({ latitude, longitude: REFERENCE_LON }, zonePrayerDate(dayStart, offset), lines);
      return {
        fajr: t.fajr.getTime(), sunrise: t.sunrise.getTime(), dhuhr: t.dhuhr.getTime(), asr: t.asr.getTime(),
        maghrib: t.maghrib.getTime(), isha: t.isha.getTime(), sunset: t.sunset.getTime(),
      };
    };
    return edgesFrom(latitude, REFERENCE_LON, day(part === 'early' ? -1 : 0), day(part === 'late' ? 1 : 0), sun, last);
  };
  if (lat < 60) return at(lat, PLAIN_EDGES);
  // Past the end of either day's lines, the last place south of it that has them both.
  const ends = [0, part === 'early' ? -1 : part === 'late' ? 1 : 0]
    .map((offset) => lineEnds(zonePrayerDate(dayStart, offset), lines, 50, lat).polar ?? lat);
  const end = Math.min(...ends);
  return at(lat, end === lat ? PLAIN_EDGES : at(end - 0.005, PLAIN_EDGES));
}

const cache = new WeakMap<SolarGrid, Partial<Record<DayPart, Twilight>>>();

/**
 * The wash's sun and edges for the day `grid` was built for, at `now`. The same object for the
 * same part of the same day, so it can be a dependency of the shader's uniforms.
 */
export function twilightFor(grid: SolarGrid, dayStart: number, dayLength: number, now: number): Twilight {
  const part = dayPart(now - dayStart);
  const known = cache.get(grid) ?? {};
  cache.set(grid, known);
  return (known[part] ??= build(grid, new Date(dayStart + dayLength / 2), part));
}

/** A wash with no lattice behind it yet: the sun of the day, and the sky's own edges. */
export function plainTwilight(noon: Date): Twilight {
  const { declRad, eotMin } = solarParams(noon);
  return {
    eotMin, sinDecl: Math.sin(declRad), cosDecl: Math.cos(declRad),
    edges: Array.from({ length: EDGE_NODES }, () => PLAIN_EDGES).flat(),
  };
}

function build(grid: SolarGrid, noon: Date, part: DayPart): Twilight {
  const sun = solarParams(noon);
  const { lats, lons, pt } = grid;
  // One meridian answers for all: along a parallel a prayer comes at the same depth of the sun.
  let column = 0;
  for (let j = 1; j < lons.length; j++) {
    if (Math.abs(lons[j]! - REFERENCE_LON) < Math.abs(lons[column]! - REFERENCE_LON)) column = j;
  }
  const yesterday = part === 'early' ? grid.dayDrift?.(-1) : undefined;
  const tomorrow = part === 'late' ? grid.dayDrift?.(1) : undefined;
  let last = PLAIN_EDGES;
  const rows = lats.map((lat, i) => {
    const today = pt[i]![column]!;
    const time = (key: keyof PointTimes, moved?: PointTimes[]): number => today[key] + (moved?.[i]?.[key] ?? 0);
    last = edgesFrom(lat, lons[column]!,
      { maghrib: time('maghrib', yesterday), isha: time('isha', yesterday) },
      { sunrise: time('sunrise', tomorrow), fajr: time('fajr', tomorrow) }, sun, last);
    return last;
  });

  const edges: number[] = [];
  let i = 0;
  for (let k = 0; k < EDGE_NODES; k++) {
    const y = nodeY(k);
    while (i + 2 < lats.length && mercY(lats[i + 1]!) > y) i++;
    const y0 = mercY(lats[i]!), y1 = mercY(lats[i + 1]!);
    const t = clamp((y0 - y) / (y0 - y1), 0, 1);
    for (let c = 0; c < 4; c++) edges.push(rows[i]![c]! * (1 - t) + rows[i + 1]![c]! * t);
  }
  return { eotMin: sun.eotMin, sinDecl: Math.sin(sun.declRad), cosDecl: Math.cos(sun.declRad), edges };
}

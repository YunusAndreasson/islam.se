// The solar field: turn the prayer-times engine into map geometry.
//
// IMPORTANT — validity: every *moment* on this map comes from adhan via
// computePrayerTimes(). Nothing here invents a prayer time. The lines are the
// locus where a real prayer time equals the chosen instant. (The twilight
// wash that actually renders is independent of this file — pure sun geometry in
// washShader.ts, with its CPU twin in skia/washColor.ts; this file only feeds the
// sweeping prayer LINES.)
//
// There are two approximations, and both serve the lines alone: a time the reader is shown or
// alerted at is always adhan's own, for their own position, never one read off this lattice.
//  • `between`: over Sweden only every fourth column is asked of adhan. Along a parallel a
//    prayer time is a straight line, so the columns between are read off it, to about a second.
//  • `nearestOccurrence`: where the day the lattice was built for is not the day the prayer
//    belongs to, the neighbouring day's time is this one's moved by the difference between the
//    two days on that parallel (`dayDrift`), not computed point by point.
//
// We compute a grid of prayer times ONCE per (date, settings) — that's the only
// expensive step — then per displayed instant it's cheap arithmetic on the cache.
import type { LngLatBounds } from '@maplibre/maplibre-react-native';
import type { Feature, FeatureCollection, MultiLineString } from 'geojson';

import type { LonLat } from '@/lib/coordinates';
import { CAMERA_MAX_BOUNDS, expandBounds } from '@/lib/map/camera-bounds';
import { computeLineTimes, computePrayerTimes, PRAYER_ORDER, type PrayerKey } from '@/lib/prayer-times';
import type { PrayerSettings } from '@/lib/settings/types';
import {
  appendCellSegments,
  catmullRom,
  chainSegments,
  labelPlacement,
  marchingSquares,
  orientNorthFirst,
  type Segment,
  smoothChain,
} from './contour';
import { solarParams } from './sun';

// THE LATTICE IS GRADED, AND IT COVERS EVERYWHERE THE CAMERA CAN LOOK.
//
// It used to be a Sweden-shaped box (lat 50→73, lon 0→34) while the camera's leash was
// continental, so every sweeping line ended in mid-sea at an invisible rectangle the
// reader could pan to but never past. A prayer line is not a Swedish object — at any
// instant ʿIshāʾ is beginning somewhere — and it should run off the edge of the screen,
// not stop inside it.
//
// WHY GRADED RATHER THAN SIMPLY WIDER. Measured against adhan itself, by handing back
// every drawn vertex and asking what the prayer really is at that point, over Sweden:
//
//   lat 0.42  lon 0.52   1 s        lat 1    lon 0.52    3 s
//   lat 0.42  lon 2      1 s        lat 2    lon 0.52    6 s
//   lat 0.42  lon 8      2 s        lat 4    lon 0.52   15 s
//
// Longitude resolution is very nearly FREE: a prayer time shifts by exactly 4 minutes per
// degree of longitude, and linear interpolation across a cell reproduces a linear field
// exactly. Latitude is where the entire error lives, because that is the direction the
// field curves in. So the two axes are graded independently, the core keeps the resolution
// every line over Sweden was tuned against, and the far field is coarsened mostly in the
// direction that costs nothing — which is what makes the wider box 70 × 84 = 5880 points
// against the old 3752 instead of several times that.
const DEFAULT_GRID_BOUNDS: LngLatBounds = expandBounds(
  CAMERA_MAX_BOUNDS,
  6,
  5,
);
/**
 * The box the app is actually about: Sweden with the sea and neighbours around it. Two
 * things are anchored to it — the core's fine step, and where a line's label pill is
 * allowed to sit (see buildLines).
 *
 * Sized generously past the camera's Sweden framing so the whole viewport is at the fine
 * step at the locked zoom-out; a tighter core left the edges visibly coarser.
 */
const CORE_BOUNDS: LngLatBounds = [0.0, 50.0, 34.0, 73.0];
/** Inside CORE_BOUNDS — unchanged from when the lattice WAS the core, because this is the
 *  resolution every line over Sweden was tuned against (see the smoothing note in
 *  buildLines) and the focus of this app is Sweden. Measured after the widening: every
 *  vertex over the country is still within 2 s of adhan, which field.test.ts pins. */
const CORE_LAT_STEP = 0.42;
const CORE_LON_STEP = 0.52;
/** Outside it, once the ramp below has run out. Measured over the whole box, the far field
 *  lands within a couple of minutes of adhan — well under a pixel at the zooms from which
 *  any of it is visible, and the camera cannot leave Europe at all. */
const FAR_LAT_STEP = 4.0;
const FAR_LON_STEP = 8.0;
/** How fast the step grows leaving the core. A jump straight from 0.52° to 8° would put a
 *  1:15 cell ratio against the core's edge, and marching squares interpolates per cell —
 *  so the line would visibly kink where the two met. Ramping keeps every cell within 1.6×
 *  of its neighbour, and is short enough to cost only a handful of rows. */
const AXIS_GROWTH = 1.6;
/** Of the core's columns, every how many are asked of adhan. See {@link between}. */
const CORE_LON_STRIDE = 4;
const MS_PER_LON_DEGREE = 240_000;
const DAY_MS = 86_400_000;
/** The most a prayer may move from one day to the next and still be the same line a day on. */
const MAX_DAY_DRIFT_MS = 3_600_000;

/** Prayer + sun-event times (ms epoch; NaN where adhan can't resolve them) at one point. */
export interface PointTimes {
  fajr: number;
  sunrise: number;
  dhuhr: number;
  asr: number;
  maghrib: number;
  isha: number;
  sunset: number;
}

const POINT_KEYS = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha', 'sunset'] as const satisfies readonly (keyof PointTimes)[];

export interface SolarGrid {
  lats: number[];
  lons: number[];
  /** pt[latIdx][lonIdx] */
  pt: PointTimes[][];
  /** For each row, how far each time is from this day's on the day before (−1) or after (+1):
   *  some 24 h, plus or minus the few minutes the sun has changed by. Worked out when first
   *  asked for. Without it a neighbouring day is taken to be 24 h away exactly. */
  dayDrift?: (side: -1 | 1) => PointTimes[];
  /** Where the lines of a trimmed lattice end in the north: see {@link lineEnds}. */
  ends?: LineEnds;
}

export interface GridOptions {
  bounds?: LngLatBounds;
  latStep?: number;
  lonStep?: number;
  /** Leave out what the map must not draw, and follow every line to its true end (lineEnds). */
  trim?: boolean;
}

/** The parallels where the day's lines end, or null where they run off the lattice. */
export interface LineEnds {
  /** Past this the sun does not rise, or does not set: Fajr, Shurūq, Maghrib and ʿIshāʾ end. */
  polar: number | null;
  /** Past this the night is too short for a Fajr and an ʿIshāʾ of its own: their lines have run
   *  into Shurūq's and Maghrib's. Null where they reach as far as those do. */
  night: number | null;
  /** Past this the noon sun is too low for an ʿAṣr worth drawing. */
  asr: number | null;
}

/**
 * The noon sun's height, in degrees, below which the ʿAṣr line is not drawn.
 *
 * With the sun this low the shadow is long at noon already, and adhan's search for ʿAṣr, which
 * takes one step from a guess, lands minutes to an hour off. Drawn, that is not a small error in
 * a line but a line nobody can read: an S across Lapland at midwinter, a hook in January, loose
 * pieces over Norway. Measured for every sixth day of the season, in both schools: the line turns
 * back on itself, or the search gives up, from 2.14° down, and never above.
 */
const ASR_MIN_NOON_DEG = 2.2;

/** Rows added just south of the parallel where the sun stops rising or setting, in degrees from
 *  it. The lines arrive there flat: over the last 0.4° of latitude, one ordinary row, Maghrib
 *  runs 11° of longitude at midsummer, and that whole stretch was missing from the map. */
const TIP_ROWS = [0.2, 0.1, 0.05, 0.025, 0.012, 0.005];
/** The same for the parallel where the night runs out, which its lines reach at a slant. */
const NIGHT_ROWS = [0.12, 0.03, 0.005];
/** The meridian the day's ends and its drift are read at. Sweden's own; both are the same along
 *  a parallel to within what a pixel shows. */
export const REFERENCE_LON = 17;

/** The last latitude going north where adhan still has all of `keys`, to about 100 m. Null if it
 *  has them at `north` too. */
function lastWith(keys: readonly PrayerKey[], date: Date, settings: PrayerSettings, south: number, north: number): number | null {
  const has = (latitude: number): boolean => {
    const p = computeLineTimes({ latitude, longitude: REFERENCE_LON }, date, settings);
    return keys.every((key) => !Number.isNaN(ms(p[key])));
  };
  if (has(north)) return null;
  let lo = south, hi = north;
  while (hi - lo > 0.001) {
    const mid = (lo + hi) / 2;
    if (has(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Where the day's lines end in the north, in a box reaching from `south` to `north`. */
export function lineEnds(date: Date, settings: PrayerSettings, south: number, north: number): LineEnds {
  const noon = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), 12));
  const asr = 90 - ASR_MIN_NOON_DEG + (solarParams(noon).declRad * 180) / Math.PI;
  const polar = lastWith(['sunrise', 'maghrib'], date, settings, south, north);
  return {
    polar,
    night: lastWith(['fajr', 'isha'], date, settings, south, polar ?? north),
    asr: asr < north ? asr : null,
  };
}

/** The lattice's rows with the lines' ends among them. A row as good as on top of an added one
 *  gives way: two rows at one latitude would divide by zero in the contour. */
function withEnds(lats: number[], { polar, night, asr }: LineEnds): number[] {
  const south = lats[0]!, north = lats[lats.length - 1]!;
  const added = [
    ...(polar === null ? [] : TIP_ROWS.map((d) => polar - d)),
    ...(night === null ? [] : NIGHT_ROWS.map((d) => night - d)),
    ...(asr === null ? [] : [asr]),
  ]
    .map((v) => Number(v.toFixed(4)))
    .filter((v) => v > south && v < north);
  const rows = [...lats.filter((v) => added.every((a) => Math.abs(a - v) > 0.002)), ...added].sort((a, b) => a - b);
  return rows.filter((v, i) => i === 0 || v - rows[i - 1]! > 0.001);
}

const ms = (d: Date): number => (d instanceof Date ? d.getTime() : Number.NaN);

function axis(min: number, max: number, step: number): number[] {
  const out: number[] = [];
  for (let v = min; v <= max + 1e-9; v += step) out.push(Number(v.toFixed(4)));
  // The stepped loop stops at the last whole step <= max (e.g. 72.68 for [50, 73] step
  // 0.42), leaving an uncovered strip up to the declared bound. Append the exact max so
  // the grid actually spans the bounds it claims; the final cell is just shorter.
  const last = out[out.length - 1];
  if (last === undefined || last < max - 1e-9) out.push(Number(max.toFixed(4)));
  return out;
}

/**
 * One axis of the graded lattice: `coreStep` between `coreMin` and `coreMax`, then a step
 * growing by `growth` per sample out to `farStep` on both sides, ending exactly on `min`
 * and `max`.
 *
 * Monotone and duplicate-free by construction — marchingSquares divides by the gap between
 * neighbouring samples, so a repeated or out-of-order value would put an Infinity into a
 * line rather than merely a wrong vertex.
 */
export function gradedAxis(
  min: number,
  max: number,
  coreMin: number,
  coreMax: number,
  coreStep: number,
  farStep: number,
  growth = AXIS_GROWTH,
): number[] {
  const lo = Math.max(min, Math.min(coreMin, max));
  const hi = Math.min(max, Math.max(coreMax, min));
  const round = (v: number) => Number(v.toFixed(4));
  // Below the core, walked outward from its edge so the ramp starts at the core's own
  // step, then reversed into ascending order.
  const below: number[] = [];
  let v = lo;
  let step = coreStep;
  while (v > min + 1e-9) {
    step = Math.min(farStep, step * growth);
    v = Math.max(min, v - step);
    below.push(round(v));
  }
  below.reverse();
  const core = axis(lo, hi, coreStep);
  const out = [...below, ...core];
  v = hi;
  // Seeded from the core's LAST cell, not from coreStep. `axis` ends on the exact bound, so
  // that cell is a remainder — 0.32° where the step is 0.42° — and ramping from the nominal
  // step instead put a 2.1× jump right at the core's edge, the one place the grading exists
  // to keep smooth.
  const penultimate = core[core.length - 2];
  step = penultimate === undefined ? coreStep : hi - penultimate;
  while (v < max - 1e-9) {
    step = Math.min(farStep, step * growth);
    v = Math.min(max, v + step);
    out.push(round(v));
  }
  return out;
}

/**
 * The times at `lon`, on the straight line between two computed columns — or null where the
 * line does not hold: a time adhan could resolve at one end only, or two ends that are not
 * the four minutes per degree apart that the sun's own pace makes them (a rule for the far
 * north taking over between them).
 */
function between(west: PointTimes, westLon: number, east: PointTimes, eastLon: number, lon: number): PointTimes | null {
  const expected = (eastLon - westLon) * MS_PER_LON_DEGREE;
  const f = (lon - westLon) / (eastLon - westLon);
  const out = {} as PointTimes;
  for (const key of POINT_KEYS) {
    // Missing at both ends, two degrees apart on one parallel, is missing between them.
    if (Number.isNaN(west[key]) && Number.isNaN(east[key])) {
      out[key] = Number.NaN;
      continue;
    }
    const earlier = west[key] - east[key];
    // Written so that a NaN at one end fails it too.
    if (!(Math.abs(earlier - expected) < expected * 0.05)) return null;
    out[key] = west[key] - earlier * f;
  }
  return out;
}

/** Build the cached prayer-time lattice. Location-independent: it covers the whole map. */
export function buildGrid(
  date: Date,
  settings: PrayerSettings,
  opts: GridOptions = {},
): SolarGrid {
  // An explicit bounds/step pair means a caller wants a UNIFORM lattice of its own — the
  // introduction's year demo builds twelve coarse ones, and the tests pin the axis contract
  // on them. Only the default is graded.
  const uniform = opts.bounds !== undefined || opts.latStep !== undefined || opts.lonStep !== undefined;
  const [w, s, e, n] = opts.bounds ?? DEFAULT_GRID_BOUNDS;
  const ends = opts.trim ? lineEnds(date, settings, s, n) : undefined;
  const even = uniform
    ? axis(s, n, opts.latStep ?? CORE_LAT_STEP)
    : gradedAxis(s, n, CORE_BOUNDS[1], CORE_BOUNDS[3], CORE_LAT_STEP, FAR_LAT_STEP);
  const lats = ends ? withEnds(even, ends) : even;
  const lons = uniform
    ? axis(w, e, opts.lonStep ?? CORE_LON_STEP)
    : gradedAxis(w, e, CORE_BOUNDS[0], CORE_BOUNDS[2], CORE_LON_STEP, FAR_LON_STEP);
  const timesOn = (day: Date, latitude: number, longitude: number): PointTimes => {
    const p = (opts.trim ? computeLineTimes : computePrayerTimes)({ latitude, longitude }, day, settings);
    const out = {
      fajr: ms(p.fajr),
      sunrise: ms(p.sunrise),
      dhuhr: ms(p.dhuhr),
      asr: ms(p.asr),
      maghrib: ms(p.maghrib),
      isha: ms(p.isha),
      sunset: ms(p.sunset),
    };
    if (ends) {
      // The polar night has its twilights, and adhan their angles. But the reader's schedule there
      // is borrowed from farther south, so a line for them would be nobody's Fajr and nobody's
      // ʿIshāʾ. The map ends all four where the sun stops rising.
      if (Number.isNaN(out.sunrise)) out.fajr = Number.NaN;
      if (Number.isNaN(out.maghrib)) out.isha = Number.NaN;
      if (ends.asr !== null && latitude > ends.asr + 1e-4) out.asr = Number.NaN;
    }
    return out;
  };
  const timesAt = (latitude: number, longitude: number): PointTimes => timesOn(date, latitude, longitude);
  // The columns adhan is asked for: all of them outside the core, where they are far apart,
  // and in it every fourth, counted from its western edge, plus the eastern one.
  const coreStart = lons.indexOf(CORE_BOUNDS[0]);
  const coreEnd = lons.indexOf(CORE_BOUNDS[2]);
  const computed = lons.flatMap((_, j) =>
    uniform || j <= coreStart || j >= coreEnd || (j - coreStart) % CORE_LON_STRIDE === 0 ? [j] : [],
  );
  const pt = lats.map((lat) => {
    const row: PointTimes[] = [];
    for (const j of computed) {
      const west = row.length - 1;
      const east = timesAt(lat, lons[j]!);
      for (let k = west + 1; k < j; k++) {
        row[k] = between(row[west]!, lons[west]!, east, lons[j]!, lons[k]!) ?? timesAt(lat, lons[k]!);
      }
      row[j] = east;
    }
    return row;
  });
  const column = lons.reduce((best, lon, j) => (Math.abs(lon - REFERENCE_LON) < Math.abs(lons[best]! - REFERENCE_LON) ? j : best), 0);
  const drifts = new Map<-1 | 1, PointTimes[]>();
  const dayDrift = (side: -1 | 1): PointTimes[] => {
    const known = drifts.get(side);
    if (known) return known;
    const day = new Date(date.getFullYear(), date.getMonth(), date.getDate() + side, 12);
    // Where either day lacks the time, or the two are not neighbours at all (the edge of a polar
    // season), the row south of it answers: the lines must stay whole up to their ends.
    let last = Object.fromEntries(POINT_KEYS.map((key) => [key, side * DAY_MS])) as unknown as PointTimes;
    const rows = lats.map((lat, i) => {
      const there = timesOn(day, lat, lons[column]!);
      const here = pt[i]![column]!;
      const row = { ...last };
      for (const key of POINT_KEYS) {
        const step = there[key] - here[key];
        if (Math.abs(step - side * DAY_MS) <= MAX_DAY_DRIFT_MS) row[key] = step;
      }
      last = row;
      return row;
    });
    drifts.set(side, rows);
    return rows;
  };
  return { lats, lons, pt, dayDrift, ends };
}

export interface PrayerLineLabel {
  prayer: PrayerKey;
  lngLat: LonLat;
  /** Unit direction of the line at `lngLat`, in [lon, lat] space. */
  tangent: LonLat;
}

type PrayerLineGeometry = MultiLineString & { coordinates: LonLat[][] };
type PrayerLineProperties = { prayer: PrayerKey };

export interface SolarLines {
  lines: FeatureCollection<PrayerLineGeometry, PrayerLineProperties>;
  labels: PrayerLineLabel[];
}

// Label clearance around `avoid` (the user's dot), in screen-equivalent latitude
// degrees (see representativePoint). A degree is about 45 dp at the whole-Sweden zoom, so
// this is some 62 dp: half the widest pill and half the city's name beside it, with a gap.
// At 0.9 the pill covered »Stockholm« just as Maghrib began there.
const LABEL_AVOID_RADIUS = 1.4;

const HALF_DAY_MS = DAY_MS / 2;
/**
 * How far from `now` a cell may be and still take part in a line. Six hours is far more
 * than any cell spans (the widest is 15° of longitude — one hour — and even the hard bend
 * of Maghrib against the polar boundary stays well inside it), and it is what keeps the
 * unwrap seam below from drawing a contour of its own.
 */
const FIELD_WINDOW_MS = 6 * 3_600_000;
/**
 * The most time a single cell may span and still be contoured. Marching squares walks a
 * cell LINEARLY, which is a claim about the field being smooth at this resolution — and
 * two places on a global lattice break that claim badly:
 *
 *  • THE UNWRAP SEAM. Half a world from the reader the unwrap flips, so one corner reads
 *    +11.9 h and its neighbour −11.9 h. That cell straddles zero and would draw a line
 *    down the middle of the Pacific that no prayer is anywhere near. Measured: these are
 *    the bulk of the bad cells, and they cluster at a ~23 h spread — far outside anything
 *    real, which is why one flat cap separates them so cleanly.
 *  • THE TWILIGHT BOUNDARY. Past ~48.5° on midsummer the sun never reaches the ʿIshāʾ
 *    angle at all, and just short of it ʿIshāʾ races toward midnight. A coarse cell
 *    against that wall interpolates a crossing that is really 90 minutes away, drawn as a
 *    confident east-west line across Europe.
 *
 * An hour is chosen from the measurement, not taste. Over four dates and the whole box, an
 * honest crossing cell spans well under it — over Sweden the widest is under 10 minutes,
 * so the core is nowhere near this bound — while the artifacts sit at 23 hours. With the
 * cap in place ʿIshāʾ's worst midsummer vertex went from 91 minutes out to 3, and Sweden's
 * own vertices did not move at all.
 */
const FIELD_MAX_SPREAD_MS = 3_600_000;

/**
 * The signed distance from `now` to the occurrence of this prayer NEAREST it — which is not
 * always the one the lattice holds.
 *
 * A CALENDAR DAY IS LONGITUDE-DEPENDENT, AND THAT IS THE WHOLE PROBLEM WITH A GLOBAL FIELD.
 * The lattice is built for one calendar date (it has to be — that is what the grid cache is
 * keyed on, and what "the viewed day" means to the reader). But at 18:30 UTC, Fajr is
 * breaking at longitude +141°, where the local date is already TOMORROW. The lattice holds
 * that point's Fajr for today, twenty hours earlier, so `t − now` is −24 h there and the
 * level-0 contour does not exist at all: measured before this, the Fajr line was simply
 * MISSING from a global lattice while Dhuhr's was drawn 60° from where Dhuhr truly was.
 *
 * Unwrapping to ±12 h picks the neighbouring day's occurrence instead. How far away that is
 * is `before` or `after`: 24 h and the few minutes a prayer moves from day to day, from the
 * lattice's dayDrift.
 *
 * THOSE MINUTES ARE NOT SMALL AT HOME. After midnight in May and July the Maghrib and ʿIshāʾ
 * still crossing the north are the evening before's. Taken as today's less 24 h they were two
 * to four minutes off: the lines jumped 15 dp at the stroke of midnight, up to 59 near the
 * polar boundary, and stood that far from the reader's own times until morning.
 */
function nearestOccurrence(at: number, now: number, before = -DAY_MS, after = DAY_MS): number {
  let d = at - now;
  if (d > HALF_DAY_MS) d += before;
  else if (d < -HALF_DAY_MS) d += after;
  // Past the window there is nothing a line could legitimately be made of, and the seam
  // where the unwrap flips (|d| ≈ 12 h) would otherwise read as a 24-hour cliff — a
  // contour drawn straight down the middle of the Pacific.
  return Math.abs(d) > FIELD_WINDOW_MS ? Number.NaN : d;
}

/** The most points a curve gets between two of the lattice's crossings. */
const CURVE_SAMPLES = 12;
/** In degrees, about 3 m: a couple of pixels over Sweden at zoom 14, so a nearly straight stretch drops its spare vertices unseen. */
const CURVE_TOLERANCE_DEG = 3e-5;

/** A day's cells for one prayer, ordered by the earliest instant each could carry its line. */
interface CellIndex {
  /** Time of day of each cell's earliest corner, rounded down to a whole ms, ascending. */
  lo: Float64Array;
  /** How long after `lo` the cell's latest corner falls (ms, < FIELD_MAX_SPREAD_MS + 1). */
  span: Float64Array;
  /** Row-major cell number (i · (columns − 1) + j) of each entry. */
  cell: Int32Array;
  /** The first and last instant among the entries (their top-left corners), dates and all. */
  earliest: number;
  latest: number;
}

const CELL_INDEX = new WeakMap<SolarGrid, Map<PrayerKey, CellIndex>>();

/** Room for an entry number below the time in one sort key (see cellIndexFor). A time of day
 *  in ms times this stays far inside the 2^53 a double counts exactly. */
const KEY_RADIX = 8192;

/** a − b as a time of day, folded into (−½ day, ½ day]. */
function circularDiff(a: number, b: number): number {
  let d = (a - b) % DAY_MS;
  if (d > HALF_DAY_MS) d -= DAY_MS;
  else if (d <= -HALF_DAY_MS) d += DAY_MS;
  return d;
}

/**
 * Which cells can ever carry `prayer`'s line, and when. Built once per day's grid (the grid
 * cache hands every scrub step the same object, so the WeakMap holds it for exactly as long
 * as the day is cached).
 *
 * A cell only yields a crossing when its four corners straddle zero and lie within
 * FIELD_MAX_SPREAD_MS of each other, so every corner is then within that hour of `now`. The
 * corners' times relative to the top-left one (folded as a day, so a cell whose corners sit on
 * different calendar dates near the date line still reads as the hour it is) therefore fix a
 * short interval of the day outside which the cell is always silent — and a cell whose
 * corners span more than the hour is silent at every instant and is left out.
 *
 * The first frame of a new day waits for this sort, so each cell is packed into one number,
 * whole ms above and entry number below: typed arrays sort natively, with no object per cell
 * and no call back into JavaScript per comparison.
 */
function cellIndexFor(grid: SolarGrid, prayer: PrayerKey): CellIndex {
  let perPrayer = CELL_INDEX.get(grid);
  if (!perPrayer) {
    perPrayer = new Map();
    CELL_INDEX.set(grid, perPrayer);
  }
  const hit = perPrayer.get(prayer);
  if (hit) return hit;

  const { lats, lons, pt } = grid;
  const cols = lons.length - 1;
  const cells = Math.max(0, (lats.length - 1) * cols);
  // Past this the entry number would spill into the time, and lines would lose pieces silently.
  if (cells >= KEY_RADIX) throw new RangeError(`Solar lattice has ${cells} cells; the index holds under ${KEY_RADIX}`);
  const keys = new Float64Array(cells);
  const spans = new Float64Array(cells);
  const numbers = new Int32Array(cells);
  let count = 0;
  let earliest = Infinity;
  let latest = -Infinity;
  for (let i = 0; i + 1 < lats.length; i++) {
    const rowT = pt[i];
    const rowB = pt[i + 1];
    if (!rowT || !rowB) continue;
    for (let j = 0; j < cols; j++) {
      const tl = rowT[j]?.[prayer];
      const tr = rowT[j + 1]?.[prayer];
      const br = rowB[j + 1]?.[prayer];
      const bl = rowB[j]?.[prayer];
      if (tl === undefined || tr === undefined || br === undefined || bl === undefined) continue;
      if (!Number.isFinite(tl) || !Number.isFinite(tr) || !Number.isFinite(br) || !Number.isFinite(bl)) continue;
      const dTR = circularDiff(tr, tl);
      const dBR = circularDiff(br, tl);
      const dBL = circularDiff(bl, tl);
      const min = Math.min(0, dTR, dBR, dBL);
      const span = Math.max(0, dTR, dBR, dBL) - min;
      if (span > FIELD_MAX_SPREAD_MS) continue;
      let lo = (tl + min) % DAY_MS;
      if (lo < 0) lo += DAY_MS;
      const whole = Math.floor(lo);
      keys[count] = whole * KEY_RADIX + count;
      // The part of a ms rounded off the start is given to the span, so the end stays put.
      spans[count] = span + (lo - whole);
      numbers[count] = i * cols + j;
      count++;
      if (tl < earliest) earliest = tl;
      if (tl > latest) latest = tl;
    }
  }
  const sorted = keys.subarray(0, count).sort();
  const index: CellIndex = { lo: new Float64Array(count), span: new Float64Array(count), cell: new Int32Array(count), earliest, latest };
  for (let k = 0; k < count; k++) {
    const entry = sorted[k]! % KEY_RADIX;
    index.lo[k] = (sorted[k]! - entry) / KEY_RADIX;
    index.span[k] = spans[entry]!;
    index.cell[k] = numbers[entry]!;
  }
  perPrayer.set(prayer, index);
  return index;
}

/** First position in the ascending `values` holding a value ≥ `x`. */
function lowerBound(values: Float64Array, x: number): number {
  let lo = 0;
  let hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (values[mid]! < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** The ms of slack around the candidate test: it may admit a cell that then yields nothing
 *  (the exact per-cell test below decides), never miss one to floating-point rounding. */
const CANDIDATE_SLACK_MS = 1;

/** What the days either side of the lattice's add to a row's times, and the most any row moves
 *  by beyond 24 h. Null for a side no cell can wrap to at `now`: most of the day that is both. */
interface Wrap { before: PointTimes[] | null; after: PointTimes[] | null; reach: number }

function wrapAt(grid: SolarGrid, prayer: PrayerKey, now: number, { earliest, latest }: Pick<CellIndex, 'earliest' | 'latest'>): Wrap {
  // A line is made of cells within the hour of `now`, so the day between them must be nearly whole.
  const nearlyDay = DAY_MS - 2 * FIELD_MAX_SPREAD_MS - MAX_DAY_DRIFT_MS;
  const before = latest - now > nearlyDay ? grid.dayDrift?.(-1) ?? null : null;
  const after = now - earliest > nearlyDay ? grid.dayDrift?.(1) ?? null : null;
  let reach = 0;
  for (const row of before ?? []) reach = Math.max(reach, Math.abs(row[prayer] + DAY_MS));
  for (const row of after ?? []) reach = Math.max(reach, Math.abs(row[prayer] - DAY_MS));
  return { before, after, reach };
}

/**
 * `prayer`'s level-0 crossings at `now` — exactly the segments marchingSquares returns over
 * the field `nearestOccurrence(time, now)` with FIELD_MAX_SPREAD_MS, in the same order, but
 * visiting only the cells whose interval can contain `now` instead of all ~5,800.
 *
 * WHY: buildLines runs on every scrub step. Filling a whole field per prayer and walking
 * every cell cost ~34,000 cell visits per step for lines that cross a few hundred cells,
 * and it was the largest app-owned cost of a scrub in the device profile (2026-11-07).
 */
export function contourAt(grid: SolarGrid, prayer: PrayerKey, now: number): Segment[] {
  const { lats, lons, pt } = grid;
  const cols = lons.length - 1;
  const index = cellIndexFor(grid, prayer);
  const { before, after, reach } = wrapAt(grid, prayer, now, index);
  let t = now % DAY_MS;
  if (t < 0) t += DAY_MS;
  // Every candidate's lo lies in [t − maxSpread, t] on the clock face; walk that arc, in
  // one or two runs where it wraps past midnight. One ms earlier still, because the index
  // rounds lo down.
  const slack = CANDIDATE_SLACK_MS + reach;
  const from = t - FIELD_MAX_SPREAD_MS - slack - 1;
  const to = t + slack;
  const runs: [number, number][] =
    from < 0
      ? [[from + DAY_MS, DAY_MS], [0, to]]
      : to >= DAY_MS
        ? [[from, DAY_MS], [0, to - DAY_MS]]
        : [[from, to]];
  const hits: number[] = [];
  for (const [a, b] of runs) {
    for (let k = lowerBound(index.lo, a); k < index.lo.length && index.lo[k]! <= b; k++) {
      const into = circularDiff(t, index.lo[k]!);
      if (into >= -slack && into <= index.span[k]! + slack) hits.push(index.cell[k]!);
    }
  }
  // marchingSquares' row-major order, so chaining and label placement see the same input.
  hits.sort((a, b) => a - b);

  const segments: Segment[] = [];
  for (const cell of hits) {
    const i = (cell / cols) | 0;
    const j = cell - i * cols;
    const tl = pt[i]![j]![prayer];
    const tr = pt[i]![j + 1]![prayer];
    const br = pt[i + 1]![j + 1]![prayer];
    const bl = pt[i + 1]![j]![prayer];
    const topBefore = before?.[i]?.[prayer], topAfter = after?.[i]?.[prayer];
    const lowBefore = before?.[i + 1]?.[prayer], lowAfter = after?.[i + 1]?.[prayer];
    appendCellSegments(
      segments,
      lons[j]!,
      lons[j + 1]!,
      lats[i]!,
      lats[i + 1]!,
      nearestOccurrence(tl, now, topBefore, topAfter),
      nearestOccurrence(tr, now, topBefore, topAfter),
      nearestOccurrence(br, now, lowBefore, lowAfter),
      nearestOccurrence(bl, now, lowBefore, lowAfter),
      FIELD_MAX_SPREAD_MS,
    );
  }
  return segments;
}

/**
 * The same crossings the plain way: the whole field filled, every cell walked. This was
 * buildLines' path until contourAt; it stays as the reference contourAt is tested against
 * (field.props.test.ts), not for the app to call.
 */
export function contourByFullScan(grid: SolarGrid, prayer: PrayerKey, now: number): Segment[] {
  const { before, after } = wrapAt(grid, prayer, now, { earliest: -Infinity, latest: Infinity });
  const field = grid.pt.map((row, i) =>
    // NaN for a hole, which marchingSquares reads as "no data".
    row.map((cell) => (cell ? nearestOccurrence(cell[prayer], now, before?.[i]?.[prayer], after?.[i]?.[prayer]) : Number.NaN)),
  );
  return marchingSquares(grid.lats, grid.lons, field, 0, FIELD_MAX_SPREAD_MS);
}

/**
 * The sweeping prayer lines: for each prayer, the level-0 contour of
 * (prayerTime − now). A line only exists where that prayer is crossing the map at
 * this instant, so lines appear, sweep, and vanish on their own as time advances.
 *
 * `avoid` ([lon, lat], optional): keep each line's label pill clear of this point —
 * the user's location dot. Without it, a pill parks ON the dot exactly when its
 * prayer's time reaches the user's city (the line passes through their coordinates
 * at that instant — the most-watched moment on the screen).
 */
export function buildLines(
  grid: SolarGrid,
  now: number,
  avoid?: LonLat,
  prayers: readonly PrayerKey[] = PRAYER_ORDER,
): SolarLines {
  const features: Feature<PrayerLineGeometry, PrayerLineProperties>[] = [];
  const labels: PrayerLineLabel[] = [];
  for (const prayer of prayers) {
    // The level-0 contour of nearestOccurrence(time, now), visiting only the cells that
    // can carry it at this instant (see contourAt).
    const segments: Segment[] = contourAt(grid, prayer, now);
    if (segments.length === 0) continue;
    // Chain the raw cell segments into paths; de-noise the coarse-grid waviness
    // (smoothChain) and then fit a smooth interpolating curve through each (centripetal
    // Catmull-Rom) so the line reads as a true curve, not the gently faceted polyline the
    // ~40 km lattice leaves behind. Label placement stays on the raw segments — the
    // smoothed line tracks them within a fraction of a cell.
    //
    // 6 de-noising passes (was 3): where a prayer time changes fast with latitude — e.g.
    // Maghrib in the far north near midsummer, whose isoline bends hard — the coarse grid
    // leaves a sharp facet that 3 passes left visible (and Mercator magnifies it up north).
    // Extra passes pull the control polygon onto the smooth underlying curve before
    // Catmull-Rom resamples it; endpoints stay pinned, so open lines still reach the edge.
    // North-first orientation so the renderer's sweep-in reveal always pours
    // north → south, one deliberate direction for every prayer (see orientNorthFirst).
    const smoothed = chainSegments(segments).map((line) =>
      orientNorthFirst(catmullRom(smoothChain(line, 6), CURVE_SAMPLES, CURVE_TOLERANCE_DEG)),
    );
    features.push({
      type: 'Feature',
      properties: { prayer },
      geometry: { type: 'MultiLineString', coordinates: smoothed },
    });
    // The pill is placed from the segments that fall in the CORE, not from the whole line.
    // representativePoint snaps to the point nearest the line's centroid, and the lattice
    // now runs from the Sahara to Svalbard: a Maghrib line running that whole way has its
    // centroid somewhere over the Mediterranean, so the pill — which used to sit on the
    // line in Sweden because the line WAS Sweden — would quietly leave the screen the
    // reader is looking at. Falls back to the whole line when none of it is in the core,
    // which is the case where the pill is off-screen anyway and any anchor will do.
    const inCore = ([lon, lat]: LonLat): boolean =>
      lon >= CORE_BOUNDS[0] && lon <= CORE_BOUNDS[2] && lat >= CORE_BOUNDS[1] && lat <= CORE_BOUNDS[3];
    const coreSegments = segments.filter(([a, b]) => inCore(a) || inCore(b));
    const placement = labelPlacement(
      coreSegments.length > 0 ? coreSegments : segments,
      avoid,
      LABEL_AVOID_RADIUS,
    );
    if (placement) labels.push({ prayer, lngLat: placement.point, tangent: placement.tangent });
  }
  return { lines: { type: 'FeatureCollection', features }, labels };
}

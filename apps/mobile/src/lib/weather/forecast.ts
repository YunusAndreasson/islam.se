import type { IconName } from '@/components/ui/Icon';
import { nearestPlace } from '@/lib/places/nearest';
import type { LatLng } from '@/lib/prayer-times';
import { sunAltitudeDeg } from '@/lib/solar/sun';
import { addZoneDays, startOfZoneDay } from '@/lib/zone-time';

export const HOUR = 3600000;
// scripts/weather: 48 hours of seven planes, then eight days of four.
const HOURS = 48;
const PLANES = 7;
const DAYS = 8;
// Stored as the change from the previous present hour, modulo 255.
const DELTA = [0, 3, 4, 6];
type Point = [number, number];
type Grid = { points: Point[]; outline: Point[][] };
export type Snapshot = {
  v: 2; id: string; created: number; start: number; blocks: string[];
  daily: { first: number; blocks: string[] };
};
export type Bundle = { grid: Grid; forecast: Snapshot; etag: string };

// A late publication can already be several hours into its forecast window.
// Use the same cutoff on disk, after a network response and on screen.
export function forecastExpiry(f: Snapshot) {
  return Math.min(f.created + 6*HOUR, f.start + 7*HOUR);
}

export function validWindow(f: Snapshot, now: number) {
  return Number.isFinite(f.created) && Number.isFinite(f.start)
    && now >= f.created - 5 * 60000 && f.start <= now && now < forecastExpiry(f);
}

export function validSnapshot(value: unknown, now: number): value is Snapshot {
  const f = value as Snapshot | null;
  return !!f && f.v === 2 && typeof f.id === 'string' && /^[a-f0-9]{20}$/.test(f.id)
    && validWindow(f, now) && Array.isArray(f.blocks) && f.blocks.length === HOURS * PLANES
    && !!f.daily && Number.isFinite(f.daily.first)
    && Array.isArray(f.daily.blocks) && f.daily.blocks.length === DAYS * 4;
}

export function validBundle(value: unknown, now: number): value is Bundle {
  const bundle = value as Bundle | null;
  if (!bundle || !validSnapshot(bundle.forecast, now)
    || typeof bundle.etag !== 'string' || /[^ -~]/.test(bundle.etag)) return false;
  const { grid, forecast } = bundle;
  const point = (p: Point) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)
    && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;
  if (!Array.isArray(grid?.points) || !grid.points.length || !grid.points.every(point)
    || !Array.isArray(grid.outline) || !grid.outline.length
    || !grid.outline.every(r => Array.isArray(r) && r.length >= 3 && r.every(point))) return false;
  const size = grid.points.length;
  const padding = (3 - size % 3) % 3;
  // Lengths only: the planes are 2.5 million characters, of which `byte` reads and checks 368 pairs.
  const plane = (b: unknown) => typeof b === 'string' && b.length === 4 * Math.ceil(size / 3)
    && b.endsWith('='.repeat(padding)) && b[b.length - padding - 1] !== '=';
  return forecast.blocks.every(plane) && forecast.daily.blocks.every(plane);
}

// Read only the chosen cell from each base64 plane. No national array of JS objects.
// 255 is a reading the server did not have, NaN one that arrived damaged.
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function byte(block: string, index: number) {
  const shift = (index % 3) * 2;
  const i = Math.floor(index * 4 / 3);
  const high = alphabet.indexOf(block[i]!), low = alphabet.indexOf(block[i+1]!);
  return high < 0 || low < 0 ? NaN : ((high << 6 | low) >> (4-shift)) & 255;
}
const known = (n: number) => (n < 255 ? n : undefined);

const conditions = [
  '', 'Klart', 'Nästan klart', 'Växlande molnighet', 'Halvklart', 'Molnigt', 'Mulet', 'Dimma',
  'Lätta regnskurar', 'Regnskurar', 'Kraftiga regnskurar', 'Åskskurar',
  'Lätta byar av snöblandat regn', 'Byar av snöblandat regn', 'Kraftiga byar av snöblandat regn',
  'Lätta snöbyar', 'Snöbyar', 'Kraftiga snöbyar', 'Lätt regn', 'Regn', 'Kraftigt regn',
  'Åska', 'Lätt snöblandat regn', 'Snöblandat regn', 'Kraftigt snöblandat regn',
  'Lätt snöfall', 'Snöfall', 'Kraftigt snöfall',
];

type Falling = 'rain' | 'sleet' | 'snow';
/** What an SMHI symbol says is in the air, apart from cloud. */
export type Phenomena = {
  falling?: Falling;
  /** 1 light, 2 moderate, 3 heavy. */
  intensity: 0 | 1 | 2 | 3;
  /** A shower passes; steady precipitation does not. */
  showers: boolean;
  thunder: boolean;
  fog: boolean;
};

export function phenomena(code: number): Phenomena {
  const none = { intensity: 0 as const, showers: false, thunder: false, fog: code === 7 };
  if (code === 11 || code === 21) {
    return { falling: 'rain', intensity: 2, showers: code === 11, thunder: true, fog: false };
  }
  if (code < 8 || code > 27) return none;
  // Codes 8–17 are showers and 18–27 steady, in the same order: rain ×3, thunder,
  // sleet ×3, snow ×3. Thunder (11, 21) is handled above.
  const showers = code < 18;
  const step = (code - (showers ? 8 : 18));
  const kind = step < 3 ? 0 : step < 7 ? 1 : 2;
  const grade = kind === 0 ? step : kind === 1 ? step - 4 : step - 7;
  return {
    falling: (['rain', 'sleet', 'snow'] as const)[kind],
    intensity: (grade + 1) as 1 | 2 | 3, showers, thunder: false, fog: false,
  };
}

export function symbol(code: number, night: boolean): IconName {
  if (code <= 2) return night ? 'clearNight' : 'sunny';
  if (code <= 4) return night ? 'cloudNight' : 'cloudDay';
  if (code <= 6) return 'cloudy';
  if (code === 7) return 'fog';
  const p = phenomena(code);
  if (p.thunder) return 'storm';
  if (p.falling === 'sleet') return 'sleet';
  if (p.falling === 'snow') return p.intensity === 3 ? 'heavySnow' : 'snow';
  if (p.intensity === 3) return 'heavyRain';
  if (p.showers) return night ? 'showersNight' : 'showersDay';
  return p.intensity === 1 ? 'drizzle' : 'rain';
}

export type Weather = {
  icon: IconName; condition: string; temperature: number;
  /** The SMHI symbol, 1–27. See `phenomena`. */
  code: number;
  probability?: number; wind?: number; gust?: number; amount?: number;
  /** Degrees the wind blows FROM, in sixteenths of the compass. */
  direction?: number;
  /** Cloud cover in oktas, 0–8. */
  cloud?: number;
};

export type Day = {
  /** Midnight, on the reader's clock, of the Swedish calendar day described. */
  start: number;
  low: number; high: number;
  icon: IconName; condition: string; code: number;
  probability?: number;
};

function peak(a?: number, b?: number) {
  return a === undefined ? b : b === undefined ? a : Math.max(a, b);
}

/** 3 thunder, 2 precipitation, 1 fog, 0 otherwise. */
export function severity(w: Pick<Weather, 'code'>) {
  const p = phenomena(w.code);
  return p.thunder ? 3 : p.falling ? 2 : p.fog ? 1 : 0;
}

const degreesOf = (b: number) => (b - 128) / 2;

export function localForecast({ grid, forecast }: Bundle, { latitude: y, longitude: x }: LatLng) {
  if (!(x >= 10 && x <= 25 && y >= 55 && y <= 70)) return;
  const inSweden = grid.outline.some(ring => {
    let inside = false;
    let [a,b] = ring[ring.length - 1]!;
    for (const [c,d] of ring) {
      if ((b > y) !== (d > y) && x < a + (c-a)*(y-b)/(d-b)) inside = !inside;
      a = c;
      b = d;
    }
    return inside;
  });
  // The simplified Natural Earth coastline cuts across central Stockholm and
  // omits small islands. Also accept fixes within 3 km of a known Swedish town.
  if (!inSweden && nearestPlace(y,x).distanceKm > 3) return;
  let index = -1;
  let best = 0.15 ** 2;
  const scale = Math.cos(y * Math.PI / 180);
  grid.points.forEach(([lon,lat],i) => {
    const distance = ((lon-x)*scale)**2 + (lat-y)**2;
    if (distance < best) { best = distance; index = i; }
  });
  if (index < 0) return;
  const bytes = forecast.blocks.map(block => byte(block, index));
  for (const plane of DELTA) {
    let last = 0;
    for (let i = plane; i < bytes.length; i += PLANES) {
      if (bytes[i] === 255) continue;
      // After a damaged change the sum stays NaN: every later hour was counted from it.
      last = (last + bytes[i]!) % 255;
      bytes[i] = last;
    }
  }
  const values = bytes.map(known);
  function at(time: number): Weather | undefined {
    const h = (time - forecast.start) / HOUR;
    if (!Number.isFinite(h) || h < 0 || h > HOURS) return;
    // SMHI labels an interval by its end. At an exact hour use the interval just ended.
    const offset = Math.max(0, Math.ceil(h)-1)*PLANES;
    const temp = values[offset], code = values[offset+1];
    if (temp === undefined || !code || !conditions[code]) return;
    const prev = values[offset-PLANES] ?? temp;
    const temperature = Math.round((temp + (prev-temp)*(Math.ceil(h)-h) - 128)/2);
    const probability = values[offset+2];
    const wind = values[offset+3], gust = values[offset+4], amount = values[offset+5];
    const sky = values[offset+6];
    const compass = sky === undefined ? 16 : Math.floor(sky / 9);
    return {
      icon: symbol(code, sunAltitudeDeg(y,x,new Date(time)) < -0.833),
      condition: conditions[code], temperature, code,
      probability: probability !== undefined && probability <= 100 ? probability : undefined,
      wind: wind === undefined ? undefined : Math.round(wind/2),
      gust: gust === undefined ? undefined : Math.round(gust/2),
      amount: amount === undefined ? undefined : amount/10,
      direction: compass < 16 ? compass * 22.5 : undefined,
      cloud: sky === undefined ? undefined : sky % 9,
    };
  }
  function journey(time: number, from = time - HOUR/2) {
    const arrival = at(time);
    if (!arrival || from > time) return;
    // At most two forecast intervals overlap the remaining walk. A period
    // ending exactly as we leave no longer contributes to the forecast.
    const start = Math.max(from, time - HOUR/2);
    const departure = at(Math.min(start + 1, time));
    if (!departure) return arrival;
    // Keep the arrival temperature and daylight. Preserve an earlier storm or
    // precipitation symbol if conditions clear before reaching the prayer.
    const early = severity(departure);
    const late = severity(arrival);
    const heavier = early === late && early >= 2 && (departure.amount ?? 0) > (arrival.amount ?? 0);
    const condition = early > late || heavier ? departure : arrival;
    return {
      ...arrival, condition: condition.condition, icon: condition.icon, code: condition.code,
      probability: peak(departure.probability, arrival.probability),
      amount: peak(departure.amount, arrival.amount),
      wind: peak(departure.wind, arrival.wind),
      gust: peak(departure.gust, arrival.gust),
    };
  }
  // The server counts days from midnight in Stockholm, which further west is still the day
  // before. Eleven in the morning there is the same date from Los Angeles to Auckland.
  const first = startOfZoneDay(forecast.daily.first + 11 * HOUR);
  const days: Day[] = [];
  for (let d = 0; d < DAYS; d++) {
    const [low, high, code, probability] = [0, 1, 2, 3].map(p => known(byte(forecast.daily.blocks[d*4 + p]!, index)));
    if (low === undefined || high === undefined || !code || !conditions[code]) continue;
    days.push({
      start: addZoneDays(first, d),
      low: Math.round(degreesOf(low)), high: Math.round(degreesOf(high)),
      icon: symbol(code, false), condition: conditions[code], code,
      probability: probability !== undefined && probability <= 100 ? probability : undefined,
    });
  }
  return { at, journey, days, created: forecast.created, start: forecast.start };
}

export type Forecast = ReturnType<typeof localForecast>;
const minus = (n: number) => String(n).replace('-', '−');
export const degrees = (w: Pick<Weather, 'temperature'>) => minus(w.temperature) + '°';
export const signed = (n: number) => minus(n) + '°';
export const spoken = (w: Weather) => w.condition + ', ' + degrees(w) + ' Celsius';

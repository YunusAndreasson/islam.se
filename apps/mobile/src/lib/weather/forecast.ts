import type { IconName } from '@/components/ui/Icon';
import { nearestPlace } from '@/lib/places/nearest';
import type { LatLng } from '@/lib/prayer-times';
import { sunAltitudeDeg } from '@/lib/solar/sun';

export const HOUR = 3600000;
type Point = [number, number];
export type Grid = { points: Point[]; outline: Point[][] };
export type Snapshot = { id: string; created: number; start: number; blocks: string[] };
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
  return !!f && typeof f.id === 'string' && /^[a-f0-9]{20}$/.test(f.id)
    && validWindow(f, now) && Array.isArray(f.blocks) && f.blocks.length === 288;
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
  return forecast.blocks.every(b => typeof b === 'string' && b.length === 4 * Math.ceil(size / 3)
    && b.endsWith('='.repeat(padding)) && /^[A-Za-z0-9+/]+$/.test(b.slice(0, b.length - padding)));
}

// Read only the chosen cell from each base64 plane. No national array of JS objects.
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function byte(block: string, index: number) {
  const shift = (index % 3) * 2;
  const i = Math.floor(index * 4 / 3);
  const n = ((alphabet.indexOf(block[i]!) << 6 | alphabet.indexOf(block[i+1]!)) >> (4-shift)) & 255;
  return n === 255 ? undefined : n;
}

const conditions = [
  '', 'Klart', 'Nästan klart', 'Växlande molnighet', 'Halvklart', 'Molnigt', 'Mulet', 'Dimma',
  'Lätta regnskurar', 'Regnskurar', 'Kraftiga regnskurar', 'Åskskurar',
  'Lätta byar av snöblandat regn', 'Byar av snöblandat regn', 'Kraftiga byar av snöblandat regn',
  'Lätta snöbyar', 'Snöbyar', 'Kraftiga snöbyar', 'Lätt regn', 'Regn', 'Kraftigt regn',
  'Åska', 'Lätt snöblandat regn', 'Snöblandat regn', 'Kraftigt snöblandat regn',
  'Lätt snöfall', 'Snöfall', 'Kraftigt snöfall',
];

export function symbol(code: number, night: boolean): IconName {
  if (code === 1) return night ? 'clearNight' : 'sunny';
  if (code <= 4) return night ? 'cloudNight' : 'cloudDay';
  if (code <= 6) return 'cloudy';
  if (code === 7) return 'fog';
  if (code === 11 || code === 21) return 'storm';
  if (code <= 10 || (code >= 18 && code <= 20)) return 'rain';
  return code <= 14 || (code >= 22 && code <= 24) ? 'sleet' : 'snow';
}

export type Weather = {
  icon: IconName; condition: string; temperature: number;
  probability?: number; wind?: number; gust?: number; amount?: number;
};

function peak(a?: number, b?: number) {
  return a === undefined ? b : b === undefined ? a : Math.max(a, b);
}

function severity(w: Weather) {
  if (w.icon === 'storm') return 3;
  if (['rain', 'snow', 'sleet'].includes(w.icon)) return 2;
  return w.icon === 'fog' ? 1 : 0;
}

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
  const values = forecast.blocks.map(block => byte(block, index));
  function at(time: number): Weather | undefined {
    const h = (time - forecast.start) / HOUR;
    if (!Number.isFinite(h) || h < 0 || h > 48) return;
    // SMHI labels an interval by its end. At an exact hour use the interval just ended.
    const offset = Math.max(0, Math.ceil(h)-1)*6;
    const temp = values[offset], code = values[offset+1];
    if (temp === undefined || !code || !conditions[code]) return;
    const prev = values[offset-6] ?? temp;
    const temperature = Math.round((temp + (prev-temp)*(Math.ceil(h)-h) - 128)/2);
    const probability = values[offset+2];
    const wind = values[offset+3], gust = values[offset+4], amount = values[offset+5];
    return {
      icon: symbol(code, sunAltitudeDeg(y,x,new Date(time)) < -0.833),
      condition: conditions[code], temperature,
      probability: probability !== undefined && probability <= 100 ? probability : undefined,
      wind: wind === undefined ? undefined : Math.round(wind/2),
      gust: gust === undefined ? undefined : Math.round(gust/2),
      amount: amount === undefined ? undefined : amount/10,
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
      ...arrival, condition: condition.condition, icon: condition.icon,
      probability: peak(departure.probability, arrival.probability),
      amount: peak(departure.amount, arrival.amount),
      wind: peak(departure.wind, arrival.wind),
      gust: peak(departure.gust, arrival.gust),
    };
  }
  return { at, journey, created: forecast.created };
}

export type Forecast = ReturnType<typeof localForecast>;
export const degrees = (w: Weather) => String(w.temperature).replace('-', '−') + '°';
export const spoken = (w: Weather) => w.condition + ', ' + degrees(w) + ' Celsius';

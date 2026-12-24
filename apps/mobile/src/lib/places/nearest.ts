// Snap an arbitrary coordinate to the closest Swedish populated place in the
// bundled dataset (PLACES). Used in two places:
//   • GPS resolves a raw fix → nearestPlace gives it a human label + a
//     marker location on the map.
//   • The picker offers a "use my GPS-snapped place" entry — same code path,
//     no separate geocoder needed (works offline, no API key).
// Brute-force great-circle distance over ~2,100 places is well under 1 ms on
// a phone, so no spatial index. Keep it that way.
import { haversineKm, isValidLatLng } from '@/lib/coordinates';
import type { SwedishPlace } from './data';

export { haversineKm } from '@/lib/coordinates';

/** The bundled gazetteer is first needed on a location match or when the picker opens. */
export function getPlaces() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Synchronous lazy load for the bundled gazetteer.
  const { PLACES } = require('./data') as typeof import('./data');
  return PLACES;
}

/** Preserve the catalogue identity in settings, including across process restarts. */
export function namedPlace(p: SwedishPlace) {
  return { name: p.name, county: p.county, population: p.population, latitude: p.lat, longitude: p.lon };
}

// Only duplicate names need a county. Keep the gazetteer lazy and avoid
// filtering the whole catalogue each time a GPS label is resolved.
let duplicateNames: Set<string> | undefined;
function findDuplicateNames() {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const { name } of getPlaces()) {
    if (seen.has(name)) duplicates.add(name);
    else seen.add(name);
  }
  return duplicates;
}

export function placeTitle(place: { name: string; county?: string }) {
  return place.county && (duplicateNames ??= findDuplicateNames()).has(place.name)
    ? `${place.name}, ${place.county}` : place.name;
}

export interface NearestPlaceMatch {
  readonly place: SwedishPlace;
  /** Great-circle distance from the input coordinate, in km. */
  readonly distanceKm: number;
}

/** Closest place in PLACES to (lat, lon). Always returns a match — the dataset is non-empty. */
export function nearestPlace(lat: number, lon: number): NearestPlaceMatch {
  if (!isValidLatLng({ latitude: lat, longitude: lon })) {
    throw new RangeError('nearestPlace requires finite latitude/longitude within ±90/±180');
  }
  // Seeded from PLACES[0] rather than tracked as an index: PLACES is a non-empty tuple
  // (see ./data.ts), so element 0 is known to exist and `best` is a SwedishPlace the whole
  // way through — the "always returns a match" contract holds by construction instead of
  // by a re-read the compiler has to take on faith.
  const places = getPlaces();
  let best: SwedishPlace = places[0];
  let bestKm = haversineKm(lat, lon, best.lat, best.lon);
  for (const candidate of places) {
    // A degree of latitude alone costs ~111.195 km on our sphere. Round
    // down for a conservative lower bound before doing any trigonometry.
    if (Math.abs(candidate.lat - lat) * 111 >= bestKm) continue;
    const km = haversineKm(lat, lon, candidate.lat, candidate.lon);
    if (km < bestKm) {
      bestKm = km;
      best = candidate;
    }
  }
  return { place: best, distanceKm: bestKm };
}

/** The best-known name for a spot on a map of the whole country: the most populous place within
 *  `km`, or null. The nearest one is as a rule a village few readers could point to. */
export function largestPlaceWithin(lat: number, lon: number, km: number): NearestPlaceMatch | null {
  let best: NearestPlaceMatch | null = null;
  for (const place of getPlaces()) {
    if ((best && place.population <= best.place.population) || Math.abs(place.lat - lat) * 111 > km) continue;
    const distanceKm = haversineKm(lat, lon, place.lat, place.lon);
    if (distanceKm <= km) best = { place, distanceKm };
  }
  return best;
}

// The five counties whose names take no genitive -s before »län«.
const BARE_COUNTIES = new Set(['Skåne', 'Kalmar', 'Uppsala', 'Örebro', 'Blekinge']);

/** A county as it is written out: »Stockholms län«, »Skåne län«. The gazetteer keeps the bare
 *  name, which under a town of the same name (Stockholm, Uppsala, Örebro) reads as a repeat. */
export function countyName(county: string): string {
  if (!county) return '';
  return `${BARE_COUNTIES.has(county) ? county : county + 's'} län`;
}


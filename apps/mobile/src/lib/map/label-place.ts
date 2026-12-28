import type { Feature } from 'geojson';

import { haversineKm, isValidLatLng, type LonLat } from '@/lib/coordinates';
import type { SwedishPlace } from '@/lib/places/data';
import { getPlaces } from '@/lib/places/nearest';

// MapLibre can move the text to any side of its anchor. Match the tile point
// to the same catalogue Search uses, then use the touch to break overlapping hits.
export function placeForLabels(hits: readonly Feature[], touch: LonLat): SwedishPlace | undefined {
  let best: SwedishPlace | undefined;
  let bestDistance = Infinity;
  for (const { properties, geometry } of hits) {
    if (!properties || !['city', 'town', 'village'].includes(properties.class as string) || geometry?.type !== 'Point') continue;
    const [lon, lat] = geometry.coordinates;
    if (lon == null || lat == null || !isValidLatLng({ latitude: lat, longitude: lon })) continue;
    // Keep the spelling and language priority of SV_LABEL, including å, ä and ö.
    const name = properties['name:sv'] ?? properties['name:latin'] ?? properties.name;
    if (typeof name !== 'string' || !name) continue;
    const key = name.normalize().toLowerCase();
    // Allow different centres in the two datasets, but never jump to a
    // namesake in another county or across the border.
    let match: SwedishPlace | undefined;
    let closest = 5;
    for (const place of getPlaces()) {
      if (Math.abs(place.lat - lat) > 0.05 || place.name.normalize().toLowerCase() !== key) continue;
      const km = haversineKm(lat, lon, place.lat, place.lon);
      if (km < closest) {
        closest = km;
        match = place;
      }
    }
    const distance = haversineKm(touch[1], touch[0], lat, lon);
    if (match && distance < bestDistance) {
      best = match;
      bestDistance = distance;
    }
  }
  return best;
}

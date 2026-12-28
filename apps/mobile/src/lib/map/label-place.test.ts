import { describe, expect, it } from '@jest/globals';
import type { Feature } from 'geojson';

import { placeForLabels } from './label-place';

function label(name: string, coordinates: number[], kind = 'town'): Feature {
  return { type: 'Feature', properties: { name, class: kind }, geometry: { type: 'Point', coordinates } };
}

describe('placeForLabels', () => {
  it('uses the Swedish map name and the tile anchor even when the text is far from it', () => {
    const city = label('Gothenburg', [11.97, 57.71], 'city');
    city.properties = { ...city.properties, 'name:sv': 'GÖTEBORG' };
    expect(placeForLabels([city], [12.5, 58])?.name).toBe('Göteborg');
  });

  it('resolves namesakes by county and overlapping hits by distance to the tap', () => {
    const berg = label('Berg', [17.03, 60.41], 'village');
    const vik = label('Vik', [17.13, 61.68]);
    expect(placeForLabels([vik, berg], [17.1, 60.4])).toMatchObject({ name: 'Berg', county: 'Gävleborg' });
  });

  it('ignores unknown names, distant namesakes and invalid geometry', () => {
    expect(placeForLabels([
      label('Oslo', [10.75, 59.91], 'city'), label('Berg', [10.75, 59.91]),
      label('Umea', [20.26, 63.83]), label('Umeå', [NaN, 63.83]),
      label('Umeå', [20.26, 63.83], 'street'),
    ], [20.26, 63.83])).toBeUndefined();
  });
});

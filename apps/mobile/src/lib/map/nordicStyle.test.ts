import { describe, expect, it } from '@jest/globals';
import { featureFilter, type ICanonicalTileID, validateStyleMin } from '@maplibre/maplibre-gl-style-spec';

import { mercX, mercY } from './projection';
import { getPlaces } from '../places/nearest';
import { firstRunMapStyleJsonFor, nordicMapStyleFor, nordicMapStyleJsonFor, NORDIC_DARK, NORDIC_LIGHT } from './nordicStyle';

const SV_LABEL = ['coalesce', ['get', 'name:sv'], ['get', 'name:latin'], ['get', 'name']];

function layer(style: typeof NORDIC_LIGHT, id: string) {
  const found = style.layers.find((candidate) => candidate.id === id);
  if (!found) throw new Error(`Missing map layer: ${id}`);
  return found as typeof found & {
    filter?: unknown;
    minzoom?: number;
    layout?: Record<string, unknown>;
    paint?: Record<string, unknown>;
  };
}

describe.each([
  { name: 'light', style: NORDIC_LIGHT },
  { name: 'dark', style: NORDIC_DARK },
])('Nordic $name place-label policy', ({ style }) => {
  it('reveals walking detail in stages below place labels and keeps street names on roads', () => {
    const ids = style.layers.map(l => l.id);
    for (const [id, minzoom] of [['roads_local', 12], ['buildings', 14], ['paths', 14], ['street_names', 14]] as const) {
      expect(layer(style, id)).toMatchObject({ source: 'openmaptiles', minzoom });
      expect(ids.indexOf(id)).toBeLessThan(ids.indexOf('label_city'));
    }
    expect(layer(style, 'street_names')).toMatchObject({
      'source-layer': 'transportation_name', layout: { 'symbol-placement': 'line', 'text-field': SV_LABEL },
    });
    const accepts = (id: string, kind: string) => featureFilter(layer(style, id).filter as never, id).filter(
      { zoom: 16 }, { type: 'LineString', properties: { class: kind }, geometry: [] },
      { z: 16, x: 0, y: 0 } as ICanonicalTileID);
    expect(accepts('roads_local', 'minor')).toBe(true);
    expect(accepts('paths', 'path')).toBe(true);
    expect(accepts('street_names', 'minor')).toBe(true);
    expect(accepts('street_names', 'rail')).toBe(false);
  });

  it('keeps Copenhagen out of the existing city layer and prioritises Swedish cities', () => {
    const cities = layer(style, 'label_city');

    expect(cities.filter).toEqual([
      'all',
      ['==', ['get', 'class'], 'city'],
      ['!', ['in', SV_LABEL, ['literal', ['Köpenhamn', 'København', 'Copenhagen']]]],
    ]);
    expect(cities.layout?.['symbol-sort-key']).toEqual([
      'match',
      SV_LABEL,
      ['Stockholm', 'Göteborg', 'Malmö'],
      0,
      ['Östersund', 'Växjö'],
      1,
      ['+', 10, ['coalesce', ['get', 'rank'], 99]],
    ]);
  });

  it('shows and prioritises Kiruna/Borlänge in the existing town layer from source zoom 7', () => {
    const towns = layer(style, 'label_town');

    expect(towns.minzoom).toBe(7);
    expect(towns.layout?.['symbol-sort-key']).toEqual([
      'match',
      SV_LABEL,
      ['Kiruna', 'Borlänge'],
      0,
      ['+', 10, ['coalesce', ['get', 'rank'], 99]],
    ]);
  });

  it('does not introduce a curated place source or extra place-label layer', () => {
    expect(Object.keys(style.sources)).toEqual(['openmaptiles', 'terrain']);
    expect(style.layers.filter((candidate) => candidate.id.startsWith('label_')).map((candidate) => candidate.id))
      .toEqual(['label_country', 'label_town', 'label_city']);
  });

  // The top symbol layer is placed first. Peaks used to be on top, and Stockholm and
  // Göteborg went nameless between z7 and z10 while 45 m hills around them were labelled.
  it('lets cities win the room over towns, and towns over summits', () => {
    const ids = style.layers.map(l => l.id);
    const order = ['mountain_peak', 'label_town', 'label_city'].map(id => ids.indexOf(id));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    const shows = (zoom: number, ele: number | undefined) => featureFilter(layer(style, 'mountain_peak').filter as never, 'mountain_peak').filter(
      { zoom }, { type: 'Point', properties: { rank: 1, ele }, geometry: [[{ x: 0, y: 0 }]] }, { z: 0, x: 0, y: 0 } as ICanonicalTileID);
    expect([shows(6, 2097), shows(9, 306), shows(9, 72), shows(9, undefined), shows(14, 72), shows(14, undefined)])
      .toEqual([true, true, false, false, true, true]);
  });

  // buildStyle() ends in `as unknown as StyleSpecification`, so TypeScript checks
  // NOTHING about the layers it returns — a misspelt paint property or a malformed
  // expression compiles clean, ships, and silently renders nothing on device. This is
  // the only thing standing between that cast and a blank basemap.
  it('is a valid MapLibre style', () => {
    const errors = validateStyleMin(style).map((e) => `${e.message}`);
    expect(errors).toEqual([]);
  });

  // The DEM encoding is the one setting that fails SILENTLY: decode terrarium tiles
  // with the mapbox formula (or vice versa) and MapLibre reports no error, it just
  // shades a mountain range that does not exist. Pinned per provider against elevations
  // decoded from a real tile over Kebnekaise — see the comment on DEM in nordicStyle.ts.
  it('pairs the DEM tile URL with its own encoding, tile size and depth', () => {
    const dem = style.sources.terrain as {
      type: string;
      tiles: string[];
      encoding: string;
      tileSize: number;
      maxzoom: number;
    };

    expect(dem.type).toBe('raster-dem');
    if (dem.tiles[0]?.includes('maptiler')) {
      expect(dem).toMatchObject({ encoding: 'mapbox', tileSize: 512, maxzoom: 14 });
    } else {
      expect(dem).toMatchObject({ encoding: 'terrarium', tileSize: 256, maxzoom: 15 });
    }
  });

  // Both DEM sets encode bathymetry, so a hillshade drawn above the water fill shades
  // the Baltic seafloor. The opaque water fill is what hides it — this ordering is the
  // fix, and it is invisible in code review the moment someone reorders the array.
  it('draws the hillshade under the water fill so the seafloor never shows', () => {
    const ids = style.layers.map((candidate) => candidate.id);

    expect(ids.indexOf('relief')).toBeGreaterThan(ids.indexOf('background'));
    expect(ids.indexOf('relief')).toBeLessThan(ids.indexOf('water'));
  });

  // THE BUG THIS GUARDS: the RN overlay draws the user's brass location dot AT the
  // chosen place's coordinates, and it cannot take part in MapLibre's symbol collision.
  // So a place label that sits ON its own point ends up with the dot mid-word
  // ("Stoc●holm"). Every anchor offered here must therefore push the text OFF the point
  // — which is all of them except `center`. Adding `center` to either list, or dropping
  // the radial offset, silently reintroduces it.
  it.each(['label_city', 'label_town'])('never lets %s labels sit on their own point', (id) => {
    const layout = layer(style, id).layout as Record<string, unknown>;

    expect(layout['text-variable-anchor']).not.toContain('center');
    expect(layout['text-variable-anchor']).toContain('bottom');
    // A number, or a step from one offset to a wider one as the mosque glyphs arrive.
    const offsets = [layout['text-radial-offset']].flat().filter(v => typeof v === 'number');
    expect(offsets.length).toBeGreaterThan(0);
    expect(Math.min(...offsets)).toBeGreaterThan(0);
    // `text-offset` is ignored once a radial offset is set; having both is a sign
    // someone re-added the old fixed anchoring on top of the variable one.
    expect(layout['text-offset']).toBeUndefined();
  });

  // `multidirectional` is the only hillshade method that reads these three properties
  // per light source. MapLibre pairs them by index, so a mismatched length silently
  // drops or mislights a source rather than erroring.
  it('gives every hillshade light a matching direction, altitude and colour', () => {
    const paint = layer(style, 'relief').paint as Record<string, unknown[]>;

    expect(paint['hillshade-method']).toBe('multidirectional');
    const directions = paint['hillshade-illumination-direction'];
    // Named rather than chained off the index read: absent, `.length` would throw a bare
    // "of undefined" instead of saying which paint property the relief layer lost.
    expect(directions).toBeDefined();
    const lights = directions?.length ?? 0;
    expect(lights).toBeGreaterThan(1);
    expect(paint['hillshade-illumination-altitude']).toHaveLength(lights);
    expect(paint['hillshade-shadow-color']).toHaveLength(lights);
    expect(paint['hillshade-highlight-color']).toHaveLength(lights);
  });
});

// Appearance is the ONLY axis the basemap resolver has. There is deliberately no style
// choice: a remote stock style ships its own label layers and would reintroduce
// Copenhagen, which this map's Swedish place-label policy forbids. If a future change
// reintroduces a style parameter, this test is where that decision has to be re-argued.
it('resolves the basemap from the OS appearance alone', () => {
  expect(nordicMapStyleFor('light')).toBe(NORDIC_LIGHT);
  expect(nordicMapStyleFor('dark')).toBe(NORDIC_DARK);
});

// <Map> receives the pre-serialised string so it does not re-stringify the style on every
// render. It must be THE SAME style: a stale or hand-edited string would ship a basemap the
// object tests above never saw.
it('hands the map the same style, serialised once', () => {
  expect(JSON.parse(nordicMapStyleJsonFor('light'))).toEqual(NORDIC_LIGHT);
  expect(JSON.parse(nordicMapStyleJsonFor('dark'))).toEqual(NORDIC_DARK);
  expect(nordicMapStyleJsonFor('dark')).toBe(nordicMapStyleJsonFor('dark'));
});

// Country-zoom tiles labelled Oslo and Helsinki and drew Stockholm under our pin.
// The intro has its own scoped style, including Kiruna below its tile zoom.
// The capital had no name on the opening map for anyone whose pin stood elsewhere: it was
// left to the pin, which only a new reader's Stockholm default puts there.
describe('the landmarks of the opening map', () => {
  const named = (pin: { name: string; lon: number; lat: number }) =>
    (JSON.parse(firstRunMapStyleJsonFor('light', true, pin)).sources['opening-places'].data.features as { properties: { name: string } }[])
      .map(f => f.properties.name).sort();
  const at = (name: string) => { const p = getPlaces().find(q => q.name === name)!; return { name: p.name, lon: p.lon, lat: p.lat }; };

  it('names the capital for a reader elsewhere in the country', () => {
    expect(named(at('Umeå'))).toEqual(['Göteborg', 'Kiruna', 'Luleå', 'Malmö', 'Stockholm']);
  });

  it('leaves Stockholm to the pin of a reader who has not chosen yet', () => {
    expect(named({ name: 'Stockholm', lon: 18.0686, lat: 59.3293 })).toEqual(['Göteborg', 'Kiruna', 'Luleå', 'Malmö']);
  });

  it('drops a landmark whose name would run into the pin\'s', () => {
    expect(named(at('Lund'))).toEqual(['Göteborg', 'Kiruna', 'Luleå', 'Stockholm']);
    expect(named(at('Uppsala'))).toEqual(['Göteborg', 'Kiruna', 'Luleå', 'Malmö']);
    expect(named({ name: 'Din plats', lon: 12.0, lat: 57.65 })).toEqual(['Kiruna', 'Luleå', 'Malmö', 'Stockholm']);
  });
});

it.each(['light', 'dark'] as const)('isolates the Swedish opening and selected-city labels in %s', scheme => {
  const malmo = getPlaces().find(p => p.name === 'Malmö')!;
  const regular = nordicMapStyleJsonFor(scheme);
  const overview = JSON.parse(firstRunMapStyleJsonFor(scheme, true, malmo));
  expect(validateStyleMin(overview).map(e => e.message)).toEqual([]);
  expect(overview.layers.filter((l: { 'source-layer'?: string }) => l['source-layer'] === 'place')).toHaveLength(0);
  expect(overview.sources['opening-places'].data.features.map((f: { properties: { name: string } }) => f.properties.name).sort())
    .toEqual(['Göteborg', 'Kiruna', 'Luleå', 'Stockholm']);
  // The opening title is set straight on the map's top-left corner, which at the Sweden
  // frame is the Norwegian Sea: its name used to print through the title's own words. The
  // other seas are clear of it and stay; after the opening every sea is back.
  const seaShown = (style: { layers: { id: string; filter: unknown }[] }, name: string) =>
    featureFilter(style.layers.find(l => l.id === 'water_name')!.filter as never, 'water_name').filter(
      { zoom: 4 }, { type: 'Point', properties: { 'name:sv': name }, geometry: [[{ x: 0, y: 0 }]] }, { z: 0, x: 0, y: 0 } as ICanonicalTileID);
  expect(seaShown(overview, 'Norska havet')).toBe(false);
  expect(seaShown(overview, 'Östersjön')).toBe(true);
  const reading = JSON.parse(firstRunMapStyleJsonFor(scheme, false, malmo));
  expect(seaShown(reading, 'Norska havet')).toBe(true);
  expect(validateStyleMin(reading).map(e => e.message)).toEqual([]);
  for (const [id, kind] of [['label_city', 'city'], ['label_town', 'town']] as const) {
    const { filter } = featureFilter(reading.layers.find((l: { id: string }) => l.id === id).filter, id);
    const tile = { z: 0, x: 0, y: 0 } as ICanonicalTileID;
    function shows(name: string, lon: number, lat: number) {
      return filter({ zoom: 8 }, { type: 'Point', properties: { name, class: kind },
        geometry: [[{ x: mercX(lon) * 8192, y: mercY(lat) * 8192 }]] }, tile);
    }
    expect(shows('Malmö', malmo.lon, malmo.lat)).toBe(false);
    expect(shows('Malmö', 18.0, 59.0)).toBe(false); // by name: see nordicStyle.ts
    expect(shows('Lund', 13.19, 55.7)).toBe(true);
  }
  expect(nordicMapStyleJsonFor(scheme)).toBe(regular);
  expect(JSON.stringify(nordicMapStyleFor(scheme))).toBe(regular);
});

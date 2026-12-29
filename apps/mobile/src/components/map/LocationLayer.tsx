// Geographic content belongs to MapLibre's camera: the user's dot and qibla ray
// move with the basemap even when JS is busy rebuilding prayer contours.
import { GeoJSONSource, Layer } from '@maplibre/maplibre-react-native';
import { useMemo } from 'react';
import { useWindowDimensions } from 'react-native';

import { latLngOf, type LonLat } from '@/lib/coordinates';
import { slotFor } from '@/lib/map/layer-slots';
import { greatCirclePoints, KAABA } from '@/lib/qibla';
import { useActiveScheme, useColors } from '@/theme/useColors';
import { canvasColor } from '@/theme/wide-color';

/** Up to this zoom the app prints the reader's town itself, above the prayer lines
 *  (FirstCityLabel). From here on the mosque glyphs arrive, and the basemap's own copy is
 *  the one that knows how to find room among them. */
export const HOME_NAME_MAX_ZOOM = 7;
/** How far that name follows the phone's text size. The map's other names do not follow it at
 *  all, and at 200 % »Stockholm« reached across the Baltic, over »Tallinn«. */
export const HOME_NAME_MAX_SCALE = 1.3;

interface Props {
  point: LonLat;
  showQibla: boolean;
  /** The town whose name the app prints. The map keeps its room free, see below. */
  home?: { name: string; point: LonLat } | null;
}

export function LocationLayer({ point, showQibla, home }: Props) {
  const colors = useColors();
  const scheme = useActiveScheme();
  const { fontScale } = useWindowDimensions();
  const dot = useMemo<GeoJSON.Feature<GeoJSON.Point>>(
    () => ({
      type: 'Feature',
      properties: {},
      geometry: { type: 'Point', coordinates: point },
    }),
    [point],
  );
  const arc = useMemo<GeoJSON.Feature<GeoJSON.LineString>>(
    () => ({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: greatCirclePoints(latLngOf(point), KAABA, 96),
      },
    }),
    [point],
  );
  const homeName = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point> | null>(() => home ? {
    type: 'FeatureCollection',
    features: [[home.name, 'left', 0.85], ['ooo', 'right', -0.4]].map(([text, anchor, x]) => ({
      type: 'Feature',
      properties: { text, anchor, offset: [x, 0] },
      geometry: { type: 'Point', coordinates: home.point },
    })),
  } : null, [home]);
  // Keep the same hue at alpha zero: transparent black introduces a dark fringe.
  const rgb = Number.parseInt(colors.accent.slice(1), 16);
  const hue = `${(rgb >> 16) & 255}, ${(rgb >> 8) & 255}, ${rgb & 255}`;

  return (
    <>
      {/* Stay mounted when hidden so re-enabling the ray cannot put it above the dot. */}
      <GeoJSONSource id="location-qibla" data={arc} lineMetrics tolerance={0}>
        <Layer
          id="location-qibla-line"
          beforeId={slotFor('location-qibla-line')}
          type="line"
          layout={{
            visibility: showQibla ? 'visible' : 'none',
            'line-cap': 'round',
            'line-join': 'round',
          }}
          paint={{
            'line-width': 1.5,
            'line-gradient': [
              'interpolate', ['linear'], ['line-progress'],
              0, `rgba(${hue}, 0.5)`,
              0.33, `rgba(${hue}, 0)`,
            ],
          }}
        />
      </GeoJSONSource>
      {/* The name again, in no ink at all: it takes its place among the map's own names, so
          that a neighbouring town's stays out from under ours. A few letters on the dot's other
          side do the same there, and then the basemap's copy has no side left to stand on. A
          filter on the basemap would do half of it, and reload the whole style each time the
          reader's town changed. */}
      {homeName && (
        <GeoJSONSource id="home-name" data={homeName}>
          <Layer
            id="home-name"
            beforeId={slotFor('home-name')}
            type="symbol"
            maxzoom={HOME_NAME_MAX_ZOOM}
            layout={{
              'text-field': ['get', 'text'],
              'text-font': ['Noto Sans Bold'],
              'text-size': 14 * Math.min(fontScale, HOME_NAME_MAX_SCALE),
              'text-anchor': ['get', 'anchor'],
              'text-offset': ['get', 'offset'],
              'text-allow-overlap': true,
              'text-padding': 5,
            }}
            paint={{ 'text-opacity': 0 }}
          />
        </GeoJSONSource>
      )}
      {/* No press handler: these decorations must not steal map taps. */}
      <GeoJSONSource id="location-point" data={dot}>
        <Layer
          id="location-glow"
          beforeId={slotFor('location-glow')}
          type="circle"
          paint={{
            'circle-radius': 13,
            'circle-color': canvasColor(colors.highlight),
            'circle-opacity': 0.16,
          }}
        />
        <Layer
          id="location-dot"
          beforeId={slotFor('location-dot')}
          type="circle"
          paint={{
            // MapLibre draws the stroke outside the radius: 4 + 2 = the previous 6 dp.
            'circle-radius': 4,
            'circle-color': canvasColor(colors.highlight),
            'circle-stroke-width': 2,
            'circle-stroke-color': scheme === 'dark' ? 'rgba(225,232,255,0.9)' : '#ffffff',
          }}
        />
      </GeoJSONSource>
    </>
  );
}

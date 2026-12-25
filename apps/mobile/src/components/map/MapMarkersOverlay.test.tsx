// The prayer pills ride their lines. These pin WHERE a pill lands against the camera and
// the clock, the part a screenshot would only catch at city zoom between live rebuilds.
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { makeMutable } from 'react-native-reanimated';

import { driftedCamera, MAX_DRIFT_MS, solarDrift } from '@/lib/map/line-geometry';
import * as projection from '@/lib/map/projection';
import { type Camera, project, unproject } from '@/lib/map/projection';
import { animatedStyle, nextFrame } from '@/test-utils/animated';
import { FirstCityLabel, MapMarkersOverlay } from './MapMarkersOverlay';
import { type PrayerLineData, SolarSkiaOverlay } from './skia/SolarSkiaOverlay';

const DAY_START = Date.UTC(2026, 7, 2, 22, 0, 0);
const DAY_MS = 86_400_000;
const NOW = DAY_START + DAY_MS / 2;
// City zoom over Stockholm, where a tick's drift is hundreds of pixels.
const CITY: Camera = { lon: 18.07, lat: 59.33, zoom: 11, width: 390, height: 780 };
const ANCHOR: [number, number] = [18.07, 59.33];

const shared = <T,>(value: T) => ({ value, get: () => value, set: () => {} }) as never;

afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

/** Renders the overlay and returns where Reanimated placed the pill, and how visible. */
async function pillAt(
  geometryNow: number,
  preview: boolean,
  polylines: [number, number][][] = [[[18.07, 59.0], [18.07, 59.7]]],
  labelAt: [number, number] = ANCHOR,
  travel = 0,
) {
  await render(
    <MapMarkersOverlay
      camera={shared(CITY)}
      dayStart={DAY_START}
      dayLength={DAY_MS}
      nowFraction={shared((NOW - DAY_START) / DAY_MS)}
      geometryNow={geometryNow}
      preview={preview}
      labels={[{ prayer: 'maghrib', lngLat: labelAt, tangent: [0, 1] }]}
      lines={[{ prayer: 'maghrib', polylines }]}
      topInset={0}
      dockTravel={shared(travel)}
      bottomInset={0}
      nextKey={null}
      polarBoundary={null}
    />,
  );
  const pill = screen.getByText('Maghrib');
  // The anchor view is the pill's grandparent: anchor → chip → label.
  const anchor = pill.parent!.parent!;
  expect(anchor.parent).toHaveStyle({ direction: 'ltr' });
  const style = animatedStyle(anchor) as { transform: [{ translateX: number }, { translateY: number }] };
  const chip = animatedStyle(pill.parent!) as { opacity: number };
  return { x: style.transform[0].translateX, y: style.transform[1].translateY, opacity: chip.opacity };
}

describe('a prayer pill between live rebuilds', () => {
  it('slides up the line as the dock covers its original anchor', async () => {
    const at = await pillAt(NOW, true, undefined, ANCHOR, 500);
    expect(at.x).toBeCloseTo(CITY.width / 2, 6);
    expect(at.y).toBeCloseTo(CITY.height - 500, 6);
    expect(at.opacity).toBe(1);
  });

  // THE BUG THIS PINS: only the Skia line applied the sun's drift, so for up to 45 s after
  // each rebuild the pill stayed where its line HAD been. At z11 that is ~550 px: the pill
  // named a line that was no longer under it.
  it('sits where its line is drawn, drift included', async () => {
    const built = NOW - MAX_DRIFT_MS;
    const at = await pillAt(built, false);
    const drawn = project(ANCHOR[0], ANCHOR[1], driftedCamera(CITY, solarDrift(NOW, built, false)));
    expect(Math.abs(at.x - drawn.x)).toBeLessThan(0.5);
    expect(at.y).toBeCloseTo(drawn.y, 6);
    // The drift is not negligible here; a pill on the undrifted anchor would be far off.
    expect(project(ANCHOR[0], ANCHOR[1], CITY).x - at.x).toBeGreaterThan(400);
  });

  it('sits on the exact anchor in a scrub preview, as the lines do', async () => {
    const at = await pillAt(NOW - MAX_DRIFT_MS, true);
    const exact = project(ANCHOR[0], ANCHOR[1], CITY);
    expect(at.x).toBeCloseTo(exact.x, 6);
    expect(at.y).toBeCloseTo(exact.y, 6);
  });
});

it('gives way to the pill of a prayer ahead of it where two lines meet', async () => {
  const shownAt = async (apart: number, nextKey: 'maghrib' | 'isha' | null) => {
    const { lon, lat } = unproject(CITY.width / 2, CITY.height / 2 + apart, CITY);
    const isha: [number, number] = [lon, lat];
    const line = (at: [number, number]): [number, number][][] => [[[at[0], at[1] - 0.001], [at[0], at[1] + 0.001]]];
    await render(
      <MapMarkersOverlay
        camera={shared(CITY)} dayStart={DAY_START} dayLength={DAY_MS} nowFraction={shared(0.5)}
        geometryNow={NOW} preview topInset={0} bottomInset={0} nextKey={nextKey} polarBoundary={null}
        labels={[{ prayer: 'maghrib', lngLat: ANCHOR, tangent: [0, 1] }, { prayer: 'isha', lngLat: isha, tangent: [0, 1] }]}
        lines={[{ prayer: 'maghrib', polylines: line(ANCHOR) }, { prayer: 'isha', polylines: line(isha) }]}
      />,
    );
    await nextFrame();
    const shown = ['Maghrib', 'ʿIshāʾ'].filter((name) =>
      (animatedStyle(screen.getByText(name).parent!) as { opacity: number }).opacity === 1);
    await screen.unmount();
    return shown;
  };
  expect(await shownAt(6, null)).toEqual(['ʿIshāʾ']);
  expect(await shownAt(6, 'maghrib')).toEqual(['Maghrib']);
  expect(await shownAt(40, null)).toEqual(['Maghrib', 'ʿIshāʾ']);
});

it('waits for the lines before it names one', async () => {
  // A cold launch on a slow phone: »Maghrib« stood alone on the bare ground before the map came.
  const namesIn = makeMutable(0);
  const overlay = (
    <MapMarkersOverlay
      camera={shared(CITY)} dayStart={DAY_START} dayLength={DAY_MS} nowFraction={shared(0.5)}
      geometryNow={NOW} topInset={0} bottomInset={0} nextKey={null} polarBoundary={null} namesIn={namesIn}
      labels={[{ prayer: 'maghrib', lngLat: ANCHOR, tangent: [0, 1] }]}
      lines={[{ prayer: 'maghrib', polylines: [[[18.07, 59.0], [18.07, 59.7]]] }]}
    />
  );
  await render(overlay);
  const opacity = () => (animatedStyle(screen.getByText('Maghrib').parent!) as { opacity: number }).opacity;
  expect(opacity()).toBe(0);
  namesIn.set(1);
  await nextFrame();
  expect(opacity()).toBe(1);
});

it('fades in as another pill after a jump, and stays the same one on a tick and at midnight', async () => {
  const HOUR = 3_600_000;
  const overlay = (geometryNow: number, preview = false) => (
    <MapMarkersOverlay
      camera={shared(CITY)} dayStart={DAY_START} dayLength={DAY_MS} nowFraction={shared(0.5)}
      geometryNow={geometryNow} preview={preview} topInset={0} bottomInset={0} nextKey={null} polarBoundary={null}
      labels={[{ prayer: 'maghrib', lngLat: ANCHOR, tangent: [0, 1] }]}
      lines={[{ prayer: 'maghrib', polylines: [[[18.07, 59.0], [18.07, 59.7]]] }]}
    />
  );
  const view = await render(overlay(NOW));
  const pill = () => screen.getAllByText('Maghrib').at(-1)!;
  const first = pill();
  await view.rerender(overlay(NOW + 30_000));
  await view.rerender(overlay(NOW + 30_000 + DAY_MS));
  expect(pill()).toBe(first);
  // A scrub shows exact frames, however far it goes.
  await view.rerender(overlay(NOW + 3 * HOUR, true));
  expect(pill()).toBe(first);
  await view.rerender(overlay(NOW + 5 * HOUR));
  expect(pill()).not.toBe(first);
});

it.each(['field first', 'pills first'])('projects each new scrub contour once for the field and pill (%s)', async (order) => {
  // The field and its pill used to each project every vertex of the same immutable
  // contour when scrubbing. Count a vertex distinct from the camera and label anchor.
  const mercY = jest.spyOn(projection, 'mercY');
  const firstLatitude = 59.123;
  const nextLatitude = 59.456;
  const camera = shared(CITY);
  const nowFraction = shared(0.5);
  function overlays(latitude: number, geometryNow: number) {
    const lines: PrayerLineData[] = [{ prayer: 'maghrib', polylines: [[[18, latitude], [18.2, 59.7]]] }];
    const common = {
      camera, nowFraction, dayStart: DAY_START, dayLength: DAY_MS, geometryNow,
      preview: true, lines, nextKey: null, polarBoundary: null,
    };
    const field = <SolarSkiaOverlay {...common} userPoint={ANCHOR} imminentKey={null} arrival={null} />;
    const pills = (
      <MapMarkersOverlay {...common}
        labels={[{ prayer: 'maghrib', lngLat: ANCHOR, tangent: [0, 1] }]}
        topInset={0} bottomInset={0}
      />
    );
    return order === 'field first' ? <>{field}{pills}</> : <>{pills}{field}</>;
  }
  const view = await render(overlays(firstLatitude, NOW));
  await view.rerender(overlays(nextLatitude, NOW + 30_000));
  const contourSamples = mercY.mock.calls.map(([lat]) => lat)
    .filter((lat) => lat === firstLatitude || lat === nextLatitude);
  expect(contourSamples).toEqual([firstLatitude, nextLatitude]);
});

describe('a prayer pill whose line misses the label band', () => {
  // THE BUG THIS PINS (seen on the emulator, Maghrib on 7 November): the line crossed only
  // the top corner of the screen, above the nav discs. visibleLineLabel found no stretch of
  // it in the band and fell back to the raw anchor, so the pill stood under the status bar,
  // cut off at the screen's edge. It must not be drawn there at all.
  it('is hidden instead of standing on its raw anchor outside the band', async () => {
    // A short east-west line 15 px below the top of the screen: on screen, but above the
    // label band (the test's top inset is 0, so the band is bounded by its side margins;
    // the line runs between x = 4 and 20, left of the 32 px margin).
    const a = unproject(4, 15, CITY);
    const b = unproject(20, 15, CITY);
    const at = await pillAt(NOW, true, [[[a.lon, a.lat], [b.lon, b.lat]]], [a.lon, a.lat]);
    expect(at.x).toBeLessThan(32);
    expect(at.opacity).toBe(0);
  });

  it('is shown when its line crosses the band', async () => {
    expect((await pillAt(NOW, true)).opacity).toBe(1);
  });
});

// Polarnatt used to sit under Android's status icons. Its two-line caption
// grows with system text, so visibility depends on the measured text height.
it('sets the polar caption below its line where the header leaves no room above', async () => {
  jest.useFakeTimers();
  const overlay = (lineY: number) => <MapMarkersOverlay camera={shared({ ...CITY, lon: 16 })} dayStart={DAY_START}
    dayLength={DAY_MS} nowFraction={shared(0.5)} geometryNow={NOW} labels={[]} lines={[]}
    headerBottom={40} topInset={150} bottomInset={0} nextKey={null}
    polarBoundary={{ kind: 'polar-night', lat: unproject(140, lineY, CITY).lat }} />;
  const view = await render(overlay(80));
  const wrap = () => screen.getByText('Polarnatt', { includeHiddenElements: true }).parent!;
  await fireEvent(wrap(), 'layout', { nativeEvent: { layout: { width: 85, height: 35 } } });
  // Above the line at 110, below it at 81, and gone with the line under the header.
  for (const [lineY, opacity, top] of [[110, 1, 57], [81, 1, 91], [39, 0, null]] as const) {
    await view.rerender(overlay(lineY));
    await nextFrame();
    const box = animatedStyle(wrap().parent!);
    expect(box.opacity).toBe(opacity);
    if (top != null) expect(box.transform[1].translateY).toBeCloseTo(top);
  }
});

// The old text painted a second point and a white rectangle over the native pin.
it('places one bare, haloed city name beside the pin without needing basemap tiles', async () => {
  await render(<FirstCityLabel camera={shared(CITY)} point={ANCHOR} name="Stockholm" />);
  const name = screen.getByText('Stockholm', { exact: true });
  expect(screen.queryByText(/●/)).toBeNull();
  const style = StyleSheet.flatten(name.props.style);
  expect(style.fontWeight).toBe('700');
  expect(style.textShadowRadius).toBeGreaterThan(0);
  expect(style.textShadowColor).toBeTruthy();
  expect(style.backgroundColor).toBeUndefined();
  expect(animatedStyle(name.parent!).transform).toEqual([{ translateX: CITY.width / 2 + 12 }, { translateY: CITY.height / 2 }]);
});

it('hands the name over to the basemap at the zoom where that one takes over', async () => {
  jest.useFakeTimers();
  for (const [zoom, opacity] of [[6.5, 1], [6.875, 0.5], [7.2, 0]] as const) {
    const label = () => <FirstCityLabel camera={shared({ ...CITY, zoom })} point={[CITY.lon, CITY.lat]} name="Stockholm" maxZoom={7} />;
    const view = await render(label());
    const frame = () => screen.getByText('Stockholm', { includeHiddenElements: true }).parent!;
    await fireEvent(frame(), 'layout', { nativeEvent: { layout: { width: 74, height: 24 } } });
    await view.rerender(label());
    await nextFrame();
    expect(animatedStyle(frame()).opacity).toBeCloseTo(opacity);
    await view.unmount();
  }
});

// Android clipped the translated Text against its untranslated parent, cutting
// away the tops of the letters. The native box must contain the entire name.
it.each([
  ['Stockholm', 4.5, 74, 24, 195], ['Malmö', 12, 150, 66, 365],
] as const)('keeps the full measured %s label on screen at zoom %s', async (name, zoom, width, height, x) => {
  jest.useFakeTimers();
  const camera = { ...CITY, zoom };
  const point = unproject(x, 330, camera);
  const label = () => <FirstCityLabel camera={shared(camera)} point={[point.lon, point.lat]} name={name} />;
  const view = await render(label());
  const text = () => screen.getByText(name, { includeHiddenElements: true });
  await fireEvent(text().parent!, 'layout', { nativeEvent: { layout: { width, height } } });
  await view.rerender(label());
  // Reanimated applies the measured height on the next frame.
  await nextFrame();
  expect(StyleSheet.flatten(text().props.style).transform).toBeUndefined();
  const box = animatedStyle(text().parent!);
  const [dx, dy] = box.transform;
  expect(dy.translateY + height / 2).toBeCloseTo(330);
  expect(dx.translateX).toBeGreaterThanOrEqual(0);
  expect(dx.translateX + width).toBeLessThanOrEqual(camera.width);
  expect(box.opacity).toBe(1);
});

// During the flyover a caption could be above the status inset yet overlap the
// title, or sit inside the reading sheet. Check the entire measured caption.
it('keeps the polar caption on screen when central Sweden is not', async () => {
  jest.useFakeTimers();
  const cam = { ...CITY, lon: 20.2, zoom: 8 };
  const overlay = () => <MapMarkersOverlay camera={shared(cam)} dayStart={DAY_START}
    dayLength={DAY_MS} nowFraction={shared(0.5)} geometryNow={NOW} labels={[]} lines={[]}
    headerBottom={40} topInset={150} bottomInset={0} nextKey={null}
    polarBoundary={{ kind: 'polar-night', lat: unproject(195, 300, cam).lat }} />;
  const view = await render(overlay());
  const wrap = () => screen.getByText('Polarnatt', { includeHiddenElements: true }).parent!;
  await fireEvent(wrap(), 'layout', { nativeEvent: { layout: { width: 100, height: 35 } } });
  await view.rerender(overlay());
  await nextFrame();
  const box = animatedStyle(wrap().parent!);
  expect(box.opacity).toBe(1);
  expect(box.transform[0].translateX).toBe(16);
});

it('hides the polar caption as either edge crosses the visible map band', async () => {
  jest.useFakeTimers();
  const cam = { ...CITY, lon: 16 };
  const overlay = (bottom: number, travel = 0) => <MapMarkersOverlay camera={shared(cam)} dayStart={DAY_START}
    dayLength={DAY_MS} nowFraction={shared(0.5)} geometryNow={NOW} labels={[]} lines={[]}
    headerBottom={160} topInset={150} bottomInset={300} dockTravel={shared(travel)} nextKey={null}
    polarBoundary={{ kind: 'polar-night', lat: unproject(195, bottom + 18, cam).lat }} />;
  const view = await render(overlay(260));
  const wrap = () => screen.getByText('Polarnatt', { includeHiddenElements: true }).parent!;
  await fireEvent(wrap(), 'layout', { nativeEvent: { layout: { width: 100, height: 50 } } });
  for (const [bottom, travel, opacity] of [[141, 0, 0], [180, 0, 1], [260, 200, 1], [260, 230, 0], [481, 0, 0]] as const) {
    await view.rerender(overlay(bottom, travel));
    await nextFrame();
    expect(animatedStyle(wrap().parent!).opacity).toBe(opacity);
  }
});

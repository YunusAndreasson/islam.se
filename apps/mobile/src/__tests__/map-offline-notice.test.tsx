// The notice a reader gets when the basemap is missing because the phone has no network.
//
// ⚠️ THE HOLE THIS COVERS WAS MEASURED, NOT REASONED ABOUT. lib/map/map-diagnostics watches
// MapLibre's native log stream for failed tile requests, and that watcher is blind in the
// single most likely offline situation: on Android, MapLibre sees the OS report no
// connectivity and DEFERS its requests rather than letting them fail, so nothing is logged
// at all. The reader — in a mosque basement, on a train through Norrland, in flight mode —
// got flat land with correct prayer lines floating on it and no word about which half of
// the screen was broken.
//
// Three behaviours are pinned here, and the third is the one a refactor is most likely to
// undo, because it looks like a simplification.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { LogManager } from '@maplibre/maplibre-react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as Location from 'expo-location';
import * as Network from 'expo-network';
import * as Notifications from 'expo-notifications';

import Bonetider from '@/app/bonetider';
import { FirstRun } from '@/components/intro/FirstRun';
import { REHEARSAL_MS } from '@/components/intro/useArrivalRehearsal';
import { MapMarkersOverlay } from '@/components/map/MapMarkersOverlay';
import { SolarSkiaOverlay } from '@/components/map/skia/SolarSkiaOverlay';
import { contourDistanceKm } from '@/lib/map/line-geometry';
import { IntroProvider } from '@/lib/intro-context';
import { LocationProvider } from '@/lib/location/context';
import { resetLocationLaunchCountForTests } from '@/lib/location-hint';
import { resetNotificationLaunchCountForTests } from '@/lib/notification-hint';
import { SettingsProvider } from '@/lib/settings/context';
import { storage } from '@/lib/storage';
import { allOfType } from '@/test-utils/rendered';

// bonetider.tsx's own safety net for the reveal cover — after this it stops waiting for the
// map and shows whatever it has. Duplicated rather than imported because what matters here
// is that a net exists, not its value.
const MAP_REVEAL_TIMEOUT_MS = 8000;

const OFFLINE_COPY = /Ingen internetanslutning/;

// Every test here renders the whole Bönetider screen — MapLibre, the Skia solar overlay and
// the map datasets — which is the heaviest render in the suite, and the same reason
// screens.test.tsx gives its map tests headroom past jest's 5 s default. This file had been
// living on that default and went red on 2026-09-12 with a timeout rather than a failed
// assertion, on an unchanged commit, while a native build and an emulator were saturating
// the machine. The budget is the sibling suite's; nothing about what is asserted changes.
const MAP_RENDER_TIMEOUT = 20_000;
jest.setTimeout(MAP_RENDER_TIMEOUT);

const networkState = Network.useNetworkState as unknown as jest.MockedFunction<
  typeof Network.useNetworkState
>;

function permission(status: 'granted' | 'denied' | 'undetermined') {
  return { status, granted: status === 'granted', canAskAgain: status !== 'denied', expires: 'never' };
}

function tree() {
  return (
    <SettingsProvider>
      <IntroProvider>
        <LocationProvider>
          <Bonetider />
        </LocationProvider>
      </IntroProvider>
    </SettingsProvider>
  );
}

async function launchMap(): Promise<Awaited<ReturnType<typeof render>>> {
  const result = await render(tree());
  await act(async () => {});
  return result;
}

/**
 * Flip the connectivity the screen sees.
 *
 * The re-render is not test ceremony — it is what the real `useNetworkState` does. It is a
 * hook backed by a native subscription, so a connectivity change re-renders every consumer;
 * a jest.fn whose return value is swapped changes nothing until something else renders. Skip
 * this and the screen keeps reading the previous value from its last render, which is the
 * shape of a bug that does not exist.
 */
async function setOffline(
  view: Awaited<ReturnType<typeof render>>,
  offline: boolean,
): Promise<void> {
  networkState.mockReturnValue({ isConnected: !offline, isInternetReachable: !offline });
  await view.rerender(tree());
}

/** Nothing on disk: the next launch is a first run. */
async function freshInstall(): Promise<void> {
  for (const key of ['introSeen:v1', 'introStep:v1', 'firstRunBeat:v1', 'prayerSettings:v1', 'remindersDeclined:v1']) {
    await storage.removeItem(key);
  }
}

/** What MapLibre fires when every tile in the viewport has arrived and composited — the
 *  only honest evidence the basemap is actually there. */
async function reportFullRender(): Promise<void> {
  await act(async () => {
    await fireEvent(screen.getByTestId('sweden-map'), 'didFinishRenderingMapFully');
  });
}

beforeEach(async () => {
  await storage.removeItem('locationHintSeen:v1');
  await storage.removeItem('notificationHintSeen:v1');
  jest.clearAllMocks();
  resetLocationLaunchCountForTests();
  resetNotificationLaunchCountForTests();
  jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValue(permission('granted') as never);
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue(permission('granted') as never);
  networkState.mockReturnValue({ isConnected: true, isInternetReachable: true });
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('the offline notice', () => {
  it('shows a fresh reader the place choice and the real Malmö time before the first tile, without asking for permission', async () => {
    // A cold offline map must not gate the first run on its initial region or a GPS fix.
    await freshInstall();
    jest.setSystemTime(new Date('2026-11-23T09:41:00+01:00'));
    jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValue(permission('undetermined') as never);
    jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue(permission('undetermined') as never);
    networkState.mockReturnValue({ isConnected: false, isInternetReachable: false });
    await launchMap();
    expect(screen.getByRole('header', { name: 'Välj ort' })).toBeTruthy();
    expect(screen.getByText(OFFLINE_COPY)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Sök ort'));
    await fireEvent.press(screen.getByLabelText(/^Malmö,/));
    // No map to show the line on: the beat says what a line is, and the time is right all the same.
    expect(screen.getByRole('header', { name: /^Varje linje på kartan är en bön/ })).toBeTruthy();
    expect(screen.getByLabelText(/^Nästa bön.* i Malmö, klockan 11:59/)).toBeTruthy();
    expect(screen.getByText('11:59')).toBeTruthy();
    expect(screen.getByText(OFFLINE_COPY)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Fortsätt'));
    await fireEvent.press(screen.getByLabelText('Inte nu'));
    await fireEvent.press(screen.getByLabelText('Klar'));
    expect(screen.getByLabelText(/^(Dölj bönetider|Visa alla bönetider)$/)).toBeTruthy();
    expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    await freshInstall();
  });

  it('says nothing on a working connection', async () => {
    await launchMap();
    expect(screen.queryByText(OFFLINE_COPY)).toBeNull();
  });

  it('appears when the phone is offline and the basemap never completed', async () => {
    networkState.mockReturnValue({ isConnected: false, isInternetReachable: false });

    await launchMap();

    expect(screen.getByText(OFFLINE_COPY)).toBeTruthy();
  });

  it('stays up after the reveal cover gives up, which is when it matters most', async () => {
    // THE REGRESSION THIS EXISTS FOR. The screen has two latches that look interchangeable
    // and are not: `mapPainted` is also set by the safety-net timeout — "stop waiting and
    // show what we have" — while `mapComplete` is only ever set by the map reporting that
    // every tile arrived. Reading the notice off the former cleared it eight seconds into
    // an outage, leaving the reader with a blank map and no explanation: the exact state
    // the notice was written for.
    networkState.mockReturnValue({ isConnected: false, isInternetReachable: false });
    await launchMap();

    await act(async () => {
      jest.advanceTimersByTime(MAP_REVEAL_TIMEOUT_MS);
    });
    await act(async () => {});

    expect(screen.getByText(OFFLINE_COPY)).toBeTruthy();
  });

  it('comes back when the reader pans somewhere new while offline', async () => {
    // THE REGRESSION THIS PINS. `mapComplete` was briefly a one-way latch, which made the
    // notice a cold-launch-only affair: open the app online, go offline on a train, pan
    // north into tiles the ambient cache never held, and the reader gets blank land under
    // correct prayer lines with nothing to explain it — MapLibre on Android defers those
    // requests rather than failing them, so the log watcher stays silent too. Moving the map
    // while offline is the one moment the app can know that what is on screen may not be
    // there, so it stops claiming the basemap is complete until the map says otherwise.
    networkState.mockReturnValue({ isConnected: true, isInternetReachable: true });
    const view = await launchMap();
    await reportFullRender();
    expect(screen.queryByText(OFFLINE_COPY)).toBeNull();

    await setOffline(view, true);
    await act(async () => {
      await fireEvent(screen.getByTestId('sweden-map'), 'regionDidChange', {
        nativeEvent: { zoom: 6, bounds: [11.15, 55.35, 23.7, 69.0] },
      });
    });

    expect(screen.getByText(OFFLINE_COPY)).toBeTruthy();
  });

  it('withdraws again once the panned-to region renders completely', async () => {
    // The other half: offline over a fully cached region, the pan is followed by a settled
    // full render, and the notice must not sit there complaining about a map that is fine.
    networkState.mockReturnValue({ isConnected: false, isInternetReachable: false });
    await launchMap();
    await reportFullRender();

    await act(async () => {
      await fireEvent(screen.getByTestId('sweden-map'), 'regionDidChange', {
        nativeEvent: { zoom: 6, bounds: [11.15, 55.35, 23.7, 69.0] },
      });
    });
    await reportFullRender();

    expect(screen.queryByText(OFFLINE_COPY)).toBeNull();
  });

  it('keeps quiet over a complete map, cached or otherwise', async () => {
    // The ambient cache (lib/map/offline) means a returning reader gets the whole basemap
    // with no network at all. Announcing "du är offline" over a map that is visibly fine is
    // the app complaining about nothing, and teaches the reader to ignore the notice for
    // the times it is real.
    networkState.mockReturnValue({ isConnected: false, isInternetReachable: false });
    await launchMap();
    expect(screen.getByText(OFFLINE_COPY)).toBeTruthy();

    await reportFullRender();

    expect(screen.queryByText(OFFLINE_COPY)).toBeNull();
  });
});

// A hand-over between wifi and mobile: requests fail, the retries land a second later, and the
// map is whole again. MapLibre says so once. Said inside the silence the notice asks for, it
// was refused and never asked about again, and the notice stood over a working map.
describe('the network notice after a short interruption', () => {
  const NETWORK_COPY = /Ingen anslutning till kartan/;
  const failRequests = () => act(async () => {
    for (let i = 0; i < 3; i++) {
      (LogManager as unknown as { __emit: (log: object) => void }).__emit({
        level: 'warn', tag: 'Mbgl-HttpRequest', message: 'Request failed due to a connection error: Unable to resolve host',
      });
    }
  });
  const pass = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });

  it('withdraws by itself once the map is whole and nothing more has failed', async () => {
    await launchMap();
    await reportFullRender();
    await failRequests();
    expect(screen.getByText(NETWORK_COPY)).toBeTruthy();
    await pass(1_500);
    await reportFullRender();
    // Not yet: the renderer can finish a frame while requests are still erroring.
    expect(screen.getByText(NETWORK_COPY)).toBeTruthy();
    await pass(2_600);
    expect(screen.queryByText(NETWORK_COPY)).toBeNull();
  });

  it('stays when requests go on failing after that render', async () => {
    await launchMap();
    await reportFullRender();
    await failRequests();
    await pass(1_500);
    await reportFullRender();
    await pass(1_000);
    await failRequests();
    await pass(10_000);
    expect(screen.getByText(NETWORK_COPY)).toBeTruthy();
  });
});

// The cover waits for a complete render, which offline with one tile missing never comes: the
// cached map stayed hidden under it until the eight second net.
describe('the cached map while offline', () => {
  const cover = () => screen.queryByTestId('map-reveal-cover');
  const styleLoaded = () => act(async () => {
    await fireEvent(screen.getByTestId('sweden-map'), 'didFinishLoadingStyle');
  });
  const pass = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });

  it('is uncovered shortly after its style has loaded', async () => {
    networkState.mockReturnValue({ isConnected: false, isInternetReachable: false });
    await launchMap();
    await styleLoaded();
    expect(cover()).toBeTruthy();
    await pass(2_000);
    expect(cover()).toBeNull();
  });

  it('stays covered on a working connection until it has drawn', async () => {
    await launchMap();
    await styleLoaded();
    await pass(2_000);
    expect(cover()).toBeTruthy();
  });
});

describe('the prayer lines while offline', () => {
  // The map screen holds Skia back until the basemap's first full render (`gpuReady` in
  // app/bonetider — Sentry ISLAM-SE-J/K). Offline that render may never come, and the lines
  // are then the part of the screen still telling the truth: the notice that explains the
  // empty land opens the latch too, rather than leaving the reader with neither for the
  // reveal cover's eight seconds.
  it('come up with the offline notice, without waiting for a basemap that is not coming', async () => {
    networkState.mockReturnValue({ isConnected: false, isInternetReachable: false });
    await launchMap();
    await act(async () => {
      await fireEvent(screen.getByTestId('sweden-map'), 'regionDidChange', {
        nativeEvent: { zoom: 4.5, bounds: [11.15, 55.35, 23.7, 69.0] },
      });
    });

    expect(screen.getByText(OFFLINE_COPY)).toBeTruthy();
    expect(allOfType(SolarSkiaOverlay)).toHaveLength(1);
    // Whole at once: an entrance would wait for a painted map, and hold the next line at nothing.
    expect(allOfType(SolarSkiaOverlay)[0]!.props.still).toBe(true);
  });

  it('wait for the basemap on a working connection', async () => {
    await launchMap();
    await act(async () => {
      await fireEvent(screen.getByTestId('sweden-map'), 'regionDidChange', {
        nativeEvent: { zoom: 4.5, bounds: [11.15, 55.35, 23.7, 69.0] },
      });
    });
    expect(allOfType(SolarSkiaOverlay)).toHaveLength(0);

    // The cover's safety net is the latest they can come.
    await act(async () => {
      jest.advanceTimersByTime(MAP_REVEAL_TIMEOUT_MS);
    });
    await act(async () => {});
    expect(allOfType(SolarSkiaOverlay)).toHaveLength(1);
  });
});

// The native map's mosque icons covered the selected name, and the camera swept
// Polarnatt through the intro heading after both the header and sheet had laid out.
it('places the city in front of the native map and reserves the measured intro chrome', async () => {
  await freshInstall();
  jest.setSystemTime(new Date('2026-11-23T09:41:00+01:00'));
  networkState.mockReturnValue({ isConnected: false, isInternetReachable: false });
  await launchMap();
  const map = screen.getByTestId('sweden-map');
  await fireEvent(map, 'regionDidChange', { nativeEvent: { zoom: 4.5, bounds: [11.15, 55.35, 23.7, 69.0] } });
  const title = screen.getByRole('header', { name: /Bönetider.*i Sverige/s }).parent!;
  await fireEvent(title, 'layout', { nativeEvent: { layout: { x: 22, y: 42, width: 220, height: 189 } } });
  const markers = () => allOfType(MapMarkersOverlay)[0]!.props;
  expect(markers().headerBottom).toBeGreaterThanOrEqual(42 + 189);
  expect(markers().polarBoundary).toBeNull();
  await act(() => allOfType(FirstRun)[0]!.props.onHeight(320));
  expect(markers().bottomInset).toBeGreaterThanOrEqual(320);
  // In the first run the boundary is named only for a town its prayer's line never reaches.
  // Stockholm's does, so the boundary waits for the map the run hands over to (below).
  expect(markers().polarBoundary).toBeNull();
  // The caption steps aside for the heading; the dashed line it captions must too, or the
  // weeks the boundary falls that far north rule it straight through »Bönetider i Sverige«.
  // Both get the same band: the measured bottom of the title.
  const canvases = allOfType(SolarSkiaOverlay);
  expect(canvases.length).toBeGreaterThan(0);
  for (const canvas of canvases) {
    expect(canvas.props.boundaryClearAbove).toBeGreaterThanOrEqual(42 + 189);
  }
  // The city's name comes up with the map: here, when the reveal cover gives up on it.
  expect(screen.queryByText('Stockholm', { includeHiddenElements: true })).toBeNull();
  await act(async () => { jest.advanceTimersByTime(MAP_REVEAL_TIMEOUT_MS); });
  // Both siblings must be in this foreground, with the city above the map and below the title.
  const layers = title.parent!.children;
  // The map's own label says the town's name only: the sheet is what says it is the default.
  const city = screen.getAllByText('Stockholm', { includeHiddenElements: true })
    .find(node => node.props.style && !node.props.accessibilityRole && node.parent?.parent?.props.pointerEvents === 'none');
  expect(city).toBeDefined();
  const cityFrame = city!.parent!.parent!;
  expect(layers.indexOf(cityFrame)).toBeGreaterThan(layers.indexOf(map.parent!.parent!));
  expect(layers.indexOf(cityFrame)).toBeLessThan(layers.indexOf(title));

  // The run is left: the boundary is drawn now that nothing is laid over it.
  await fireEvent.press(screen.getByLabelText('Hoppa över'));
  expect(allOfType(MapMarkersOverlay)[0]!.props.polarBoundary?.kind).toBe('polar-night');
});

// Only the drawing moves. The first run traces the line once, for the reader's next prayer,
// and plays the minutes before it by gliding that line into place (on the UI thread, which a
// test cannot watch) while the label on it counts the minutes. The time the sheet states is
// the prayer's own throughout, and the hand-off returns the map to now.
it('plays the last minutes before the prayer on the map without changing the local prayer time', async () => {
  await freshInstall();
  jest.setSystemTime(new Date('2026-11-23T09:41:00+01:00'));
  await launchMap();
  await fireEvent(screen.getByTestId('sweden-map'), 'regionDidChange', {
    nativeEvent: { zoom: 4.5, bounds: [11.15, 55.35, 23.7, 69.0] },
  });
  await reportFullRender();
  await act(() => allOfType(FirstRun)[0]!.props.onHeight(320));
  await fireEvent.press(screen.getByLabelText('Sök ort'));
  await fireEvent.press(screen.getByLabelText(/^Malmö,/));
  const reading = () => screen.getByLabelText(/^Nästa bön.* i Malmö, klockan 11:59/);
  const overlay = () => allOfType(MapMarkersOverlay)[0]!.props;
  const drawn = () => overlay().geometryNow;
  const arrival = new Date('2026-11-23T11:59:00+01:00').getTime();

  // The contour is the prayer's own from the start, and glides; while the camera is on its
  // way to the town the line carries no label.
  expect(drawn()).toBe(arrival);
  expect(overlay().glide).toBe(true);
  // One line, the one the sentence is about: every branch drawn passes through the town. A
  // second branch of the same prayer far out to sea is left out of the lesson.
  const lines = allOfType(SolarSkiaOverlay)[0]!.props.lines;
  expect(lines).toHaveLength(1);
  expect(lines[0]!.polylines.length).toBeGreaterThan(0);
  for (const line of lines[0]!.polylines) expect(contourDistanceKm([line], [13.0, 55.6])).toBeLessThan(20);
  expect(overlay().labels).toHaveLength(0);
  expect(reading()).toBeTruthy();

  // The camera travels to the town and the map draws it; the label then stands at the start
  // of the playback. Until the minutes have been played there is nothing to play again.
  const run = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });
  await run(1100);
  await reportFullRender();
  await run(300);
  expect(overlay().labels).toHaveLength(1);
  expect(overlay().caption).toBe('11:51');
  await run(600);
  expect(screen.queryByLabelText('Visa igen')).toBeNull();
  expect(reading()).toBeTruthy();
  await run(REHEARSAL_MS + 100);
  expect(overlay().caption).toBe('11:59');
  expect(drawn()).toBe(arrival);
  expect(screen.getByRole('header', { name: /^När linjen når Malmö börjar\s\S+\.$/ })).toBeTruthy();
  // On the sheet and, now that the line has arrived, on the line's own label.
  expect(screen.getAllByText('11:59').length).toBeGreaterThan(0);
  expect(reading()).toBeTruthy();

  await fireEvent.press(screen.getByLabelText('Visa igen'));
  expect(overlay().caption).toBe('11:51');
  expect(reading()).toBeTruthy();
  await run(REHEARSAL_MS + 100);
  expect(overlay().caption).toBe('11:59');

  await fireEvent.press(screen.getByLabelText('Fortsätt'));
  await fireEvent.press(screen.getByLabelText('Inte nu'));
  await fireEvent.press(screen.getByLabelText('Klar'));
  expect(drawn()).toBe(Date.now());
  await freshInstall();
});

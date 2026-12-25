import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as MailComposer from 'expo-mail-composer';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as ExpoRouter from 'expo-router';
import { router, useLocalSearchParams } from 'expo-router';
import * as Updates from 'expo-updates';
import * as WebBrowser from 'expo-web-browser';
import type { ReactElement, ReactNode } from 'react';
import { AccessibilityInfo, Dimensions, AppState, BackHandler, type AppStateStatus, Linking, Platform, StyleSheet } from 'react-native';

import Bonetider from '@/app/bonetider';
import SokPlats from '@/app/sok-plats';
import Berakning from '@/app/(settings)/berakning';
import BytPlats from '@/app/(settings)/byt-plats';
import Installningar from '@/app/(settings)/installningar';
import Notiser from '@/app/(settings)/notiser';
import Om from '@/app/(settings)/om';
import VanligaFragor from '@/app/(settings)/vanliga-fragor';
import { TurnArc } from '@/components/ui/TurnGuide';
import { Icon } from '@/components/ui/Icon';
import Qibla from '@/app/qibla';
import { IntroProvider } from '@/lib/intro-context';
import { LocationProvider } from '@/lib/location/context';
import { setRemindersFailed } from '@/lib/reminder-failure';
import { SettingsProvider } from '@/lib/settings/context';
import { storage } from '@/lib/storage';
import { qiblaBearing, greatCirclePoints, KAABA } from '@/lib/qibla';
import { project } from '@/lib/map/projection';
import * as prayerTimes from '@/lib/prayer-times';
import * as field from '@/lib/solar/field';
import { __resetGridCache } from '@/lib/solar/grid-cache';
import { PlaceCard } from '@/components/map/PlaceCard';
import { PrayerDock } from '@/components/map/PrayerDock';
import { BurialGroundLayer } from '@/components/map/BurialGroundLayer';
import { MosqueLayer } from '@/components/map/MosqueLayer';
import { getBurialGrounds } from '@/lib/burial-grounds';
import { getMosques } from '@/lib/mosques';
import { SolarSkiaOverlay } from '@/components/map/skia/SolarSkiaOverlay';
import { MapMarkersOverlay } from '@/components/map/MapMarkersOverlay';
import { MoonDisc } from '@/components/moon/MoonDisc';
import { DEFAULT_SETTINGS } from '@/lib/settings/types';
import { Camera as NativeCamera, LogManager, Map as NativeMap, type PixelPointBounds } from '@maplibre/maplibre-react-native';
import { first } from '@/test-utils/at';
import { allOfType, hostsOfType, oneOfType } from '@/test-utils/rendered';
import { Canvas } from 'react-native-skia';
import { GestureDetector } from 'react-native-gesture-handler';

const queryGlyphs = (NativeMap as unknown as {
  queryRenderedFeatures: jest.Mock<
    (bounds: PixelPointBounds, options: { layers: string[] }) => Promise<{
      properties: { id?: string; sort?: number; class?: string; name?: string };
      geometry?: { type: 'Point'; coordinates: number[] };
    }[]>
  >;
}).queryRenderedFeatures;

const SETTINGS_KEY = 'prayerSettings:v1';

// Every test here mounts a whole screen — the map with MapLibre and the Skia overlay, or a
// settings screen hydrating from storage — so jest's 5 s default measures how busy the
// machine is rather than whether the app is correct. On 2026-09-12, with an emulator and two
// native builds saturating the box, it tripped on the Notiser test, which asserts nothing
// slow at all. The per-test MAP_RENDER_TIMEOUT arguments below are left in place as a record
// of which renders are the heaviest.
const SCREEN_RENDER_TIMEOUT = 20_000;
jest.setTimeout(SCREEN_RENDER_TIMEOUT);

// A fixed Stockholm midday, for the one test below that needs a prayer line to exist. Only
// `Date` is faked; every timer API stays real so React Testing Library's async `act()` still
// flushes — the same pattern, and the same reason, as day-navigation.test.tsx.
const PINNED_MIDDAY = Date.UTC(2026, 4, 20, 11, 0, 0); // 20 May 2026, 13:00 Europe/Stockholm
const REAL_TIMER_APIS = [
  'setTimeout',
  'clearTimeout',
  'setInterval',
  'clearInterval',
  'setImmediate',
  'clearImmediate',
  'nextTick',
  'queueMicrotask',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'requestIdleCallback',
  'cancelIdleCallback',
  'performance',
  'hrtime',
] as const;

// The map leans toward the reader as a prayer approaches (lib/map/approach), so what the
// camera does after the first settle now depends on the hour. A test about the reset chip
// must not pass or fail on whether the suite happens to run near Maghrib: it runs at 09:00,
// hours from every prayer in May. Same Date-only pattern as PINNED_MIDDAY.
const PINNED_QUIET = Date.UTC(2026, 4, 20, 7, 0, 0); // 20 May 2026, 09:00 Europe/Stockholm
async function atQuietHour(run: () => Promise<void>): Promise<void> {
  jest.useFakeTimers({ now: PINNED_QUIET, doNotFake: [...REAL_TIMER_APIS] });
  try {
    await run();
  } finally {
    jest.useRealTimers();
  }
}

// Replays one of MapLibre's own "could not fetch that" log lines — the shape mbgl emits when
// a vector tile cannot be reached. The mocked LogManager in jest.setup holds whichever
// handler the screen installed.
function tileFetchFailed(): void {
  (LogManager as unknown as { __emit: (log: object) => void }).__emit({
    level: 'warn',
    tag: 'Mbgl-HttpRequest',
    message: 'Request failed due to a connection error: Unable to resolve host',
  });
}

// Bönetider and Inställningar read settings + location context, so wrap them as
// the app does.
function withProviders(node: ReactNode) {
  return (
    <SettingsProvider>
      <IntroProvider>
      <LocationProvider>{node}</LocationProvider>
    </IntroProvider>
    </SettingsProvider>
  );
}

// Both providers do promise-based work on mount (settings hydrate from AsyncStorage; the
// location provider walks the permission → last-known → current-position chain, all
// resolved synchronously by the jest.setup mocks). Those updates land *after* the initial
// render, so a synchronous test would see them fire as "update not wrapped in act(...)"
// warnings. Rendering through here drains that microtask chain inside act so the warnings
// don't appear (and a future CI that fails on console.error stays green).
async function renderSettled(node: ReactElement): Promise<void> {
  await render(node);
  await act(async () => {});
}

async function onForegroundMap(run: (flushFrame: () => Promise<void>) => Promise<void>) {
  const active = Object.getOwnPropertyDescriptor(AppState, 'currentState')!;
  Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' });
  const frames: Parameters<typeof requestAnimationFrame>[0][] = [];
  const frame = jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback));
  try {
    await run(async () => {
      await act(async () => {
        for (const callback of frames.splice(0)) callback(0);
      });
    });
  } finally {
    frame.mockRestore();
    Object.defineProperty(AppState, 'currentState', active);
  }
}

async function withPlatform<T>(os: 'ios' | 'android', run: () => Promise<T>): Promise<T> {
  const original = Platform.OS;
  Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os });
  try {
    return await run();
  } finally {
    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => original });
  }
}

// Smoke tests: each tab screen mounts and shows its content. Cheap regression
// guard that the screens stay renderable as the app grows.
describe('tab screens', () => {
  // The map screen is the heaviest render in the suite (MapLibre + the Skia solar
  // overlay + the floating MapNav), so it gets headroom past the 5 s default — under
  // parallel-worker CPU contention a heavy render legitimately runs a few seconds.
  const MAP_RENDER_TIMEOUT = SCREEN_RENDER_TIMEOUT;

  // ISLAM-SE-2 is fixed natively (MapLibre Android 13.7.1, Vulkan SurfaceView resize
  // no longer waits, #4705: see maplibre-android.test.js). TextureView was measured
  // slower on line taps, so the basemap keeps the default SurfaceView.
  it('keeps the default SurfaceView for the Android basemap', async () => {
    await withPlatform('android', async () => {
      await renderSettled(withProviders(<Bonetider />));
      expect(screen.getByTestId('sweden-map').props.androidView).toBeUndefined();
    });
  });

  beforeEach(async () => {
    await AsyncStorage.clear();
    // These screens exercise the timetable after onboarding. Fresh-map entry has its own suite.
    await AsyncStorage.setItem('introSeen:v1', JSON.stringify({ outcome: 'completed' }));
    jest.clearAllMocks();
    // Put expo-location back to jest.setup's defaults between tests. `mockReset` is the load
    // -bearing call and `clearAllMocks` is NOT a substitute: clearAllMocks wipes recorded
    // calls only, and `mockImplementation` does not drain a queued `mockResolvedValueOnce`
    // either — verified directly, a one-shot queued in one test still answers the first call
    // of the next. Two ways that bites here: the map screen's compass button starts a
    // permission→subscribe chain that can still be in flight when a test ends, and several
    // tests below queue a one-shot denial. Either straggler lands on whichever test asks
    // next, which for the Qibla heading tests means the screen short-circuits to
    // "Platsåtkomst nekad" and never subscribes at all.
    jest.mocked(Location.watchHeadingAsync).mockReset();
    jest
      .mocked(Location.watchHeadingAsync)
      .mockImplementation((async () => ({ remove: jest.fn() })) as never);
    jest.mocked(Location.requestForegroundPermissionsAsync).mockReset();
    jest
      .mocked(Location.requestForegroundPermissionsAsync)
      .mockImplementation((async () => ({ status: 'granted', granted: true })) as never);
    jest.mocked(Location.getForegroundPermissionsAsync).mockReset();
    jest
      .mocked(Location.getForegroundPermissionsAsync)
      .mockImplementation((async () => ({ status: 'granted', granted: true })) as never);
    // The reader-abroad test moves the fix to Berlin; everyone else stands in Stockholm.
    jest.mocked(Location.getCurrentPositionAsync).mockReset();
    jest
      .mocked(Location.getCurrentPositionAsync)
      .mockImplementation((async () => ({ coords: { latitude: 59.3293, longitude: 18.0686 } })) as never);
  });

  it(
    'renders the Bönetider map',
    async () => {
      await renderSettled(withProviders(<Bonetider />));
      expect(screen.getByTestId('sweden-map')).toBeTruthy();
    },
    MAP_RENDER_TIMEOUT,
  );

  // Navigation is the floating MapNav overlay now (no hamburger): a column of instruments
  // on the left — the Qibla compass and, under it, tonight's Moon — and a settings cog on
  // the right. Press the real controls so a missing handler or wrong route breaks the test,
  // not just the label.
  it(
    'opens Qibla, Månen and Inställningar from the map nav controls',
    async () => {
      jest.clearAllMocks();
      await renderSettled(withProviders(<Bonetider />));

      // Prefix match: the compass button's label carries its live state — plain "Qibla"
      // with a heading, "…du är vänd mot Mecka" on lock, "…kompassen är inte tillgänglig"
      // with no magnetometer (which is the case under test). What this asserts is the
      // ROUTE, so pinning the exact wording would only make it break on a copy tweak.
      await fireEvent.press(screen.getByRole('button', { name: /^Qibla/ }));
      expect(router.navigate).toHaveBeenCalledWith('/qibla');

      // Same prefix trick for the Moon: its label carries tonight's phase and Hijri date, so
      // pinning the whole string would break on every new moon rather than on a real fault.
      await fireEvent.press(screen.getByRole('button', { name: /^Månen –/ }));
      expect(router.navigate).toHaveBeenCalledWith('/manen');

      const cog = screen.getByRole('button', { name: 'Inställningar' });
      expect(StyleSheet.flatten(cog.props.style)).toMatchObject({ paddingEnd: 12, paddingTop: 10 });
      await fireEvent.press(cog);
      expect(router.navigate).toHaveBeenCalledWith('/installningar');
    },
    MAP_RENDER_TIMEOUT,
  );

  // THE BUG THIS GUARDS: dragging two fingers up or down the map pitches the MapLibre
  // camera (and a twist rotates it) — both are ON by default. The Skia field and the RN
  // marker layer both project through lib/map/projection.ts, which is a closed-form
  // NORTH-UP, ZERO-PITCH Web Mercator. So the instant the basemap tilts, the prayer lines
  // carry on drawing flat and slide off it; the reported symptom was Sweden's isolines
  // ending up over Germany. It corrupts the camera mirror too, since onRegionDidChange
  // derives the viewport centre from `bounds`, and a pitched view's bounds are a trapezoid
  // running to the horizon.
  //
  // Nothing in the app's own code sets bearing or pitch, which is why the projection's
  // header could claim they are "never set" — the gap was that the USER could set them.
  // Asserted as props on the map rather than through a gesture because the failure is a
  // native-camera one that no JS-side test can reproduce.
  it(
    'never lets the user pitch or rotate the map away from the overlay projection',
    async () => {
      await renderSettled(withProviders(<Bonetider />));
      const map = screen.getByTestId('sweden-map');

      expect(map.props.touchPitch).toBe(false);
      expect(map.props.touchRotate).toBe(false);
      // Zoom stays available — the projection handles zoom exactly, and locking it would
      // cost the city-level view the mosque layer and the qibla arc are drawn for.
      expect(map.props.touchZoom).not.toBe(false);
    },
    MAP_RENDER_TIMEOUT,
  );

  // THE GAP THIS GUARDS: offline, the basemap's style loads perfectly — it is inline JSON,
  // so there is nothing to fetch — and then every tile behind it fails, which fires no map
  // event at all. The reader got flat land, correct prayer lines floating on it, and no word
  // about which half was broken. MapLibre's native log stream is the only channel that sees
  // a tile fail; the notice is driven from there now (lib/map/map-diagnostics).
  it(
    'says the map has no connection once its tiles stop arriving',
    async () => {
      await renderSettled(withProviders(<Bonetider />));

      // One failure is a transient 500 on a working connection, which MapLibre retries away.
      // A notice for it would flash on a perfectly good map.
      await act(async () => tileFetchFailed());
      expect(screen.queryByText(/Ingen anslutning till kartan/)).toBeNull();

      // A burst is what a dead tile host looks like — they arrive in the same frame. All
      // three go in ONE act deliberately: the burst is counted against a real 4 s window, so
      // splitting them around a full-tree query would let a slow machine age the first one
      // out and fail a test with nothing wrong in the code.
      await act(async () => {
        tileFetchFailed();
        tileFetchFailed();
        tileFetchFailed();
      });

      // And the promise the notice exists to make: the map is broken, the times are not.
      expect(screen.getByText(/Ingen anslutning till kartan. Bönetiderna stämmer ändå./)).toBeTruthy();
      // Recovery is unit-tested (createTroubleBurst's `msUntilQuiet`): the notice clears on the
      // next fully-rendered frame, but only once the failures have actually stopped.
    },
    MAP_RENDER_TIMEOUT,
  );

  // A 30 s live tick rebuilds the whole-country field and re-renders this screen on the JS
  // thread — the thread that also forwards each camera frame to the Skia overlay. Landing
  // mid-pan, the overlay stalls against the basemap. So the screen tells the clock when the
  // camera is moving and collects the held-back tick when it settles; this pins that the
  // wiring is present, since only `onRegionWillChange` can open that window.
  // The behaviour itself is tested at the hook (lib/solar/useSolarClock.test.ts): held back
  // once, never twice in a row, and a flush with nothing held back does nothing.
  it(
    'tells the clock when the camera starts moving, so a field rebuild can wait',
    async () => {
      await renderSettled(withProviders(<Bonetider />));
      const map = screen.getByTestId('sweden-map');

      expect(typeof map.props.onRegionWillChange).toBe('function');
      expect(typeof map.props.onRegionDidChange).toBe('function');
    },
    MAP_RENDER_TIMEOUT,
  );

  // The right-hand disc used to be a permanent "Visa min position" whenever the map was at
  // home — a location glyph beside the qibla arrow that read as a second compass. For a
  // reader in Sweden it now exists only while there is something to reset (see MapAction
  // in components/nav/MapNav).
  it('shows a reader in Sweden no map control beside the cog on the home view', async () => atQuietHour(async () => {
    await renderSettled(withProviders(<Bonetider />));
    await fireEvent(screen.getByTestId('sweden-map'), 'regionDidChange', { nativeEvent: {
      zoom: 4.5, bounds: [11.15, 55.35, 23.7, 69.0], userInteraction: false,
    } });
    // The nav itself is up — so the two absences below are the disc's, not the whole row's.
    expect(screen.getByLabelText('Inställningar')).toBeTruthy();
    expect(screen.queryByLabelText('Visa min position')).toBeNull();
    expect(screen.queryByLabelText('Återställ kartan – visa hela Sverige')).toBeNull();
  }), MAP_RENDER_TIMEOUT);

  // …but a reader abroad cannot see their dot on the Sweden home view at all, and before the
  // position control came back for them the only way to it was panning across a continent.
  it('offers a reader abroad the way to their own dot', async () => atQuietHour(async () => {
    jest.mocked(Location.getCurrentPositionAsync).mockResolvedValue({
      coords: { latitude: 52.52, longitude: 13.405 }, // Berlin
    } as never);
    await renderSettled(withProviders(<Bonetider />));
    await fireEvent(screen.getByTestId('sweden-map'), 'regionDidChange', { nativeEvent: {
      zoom: 4.5, bounds: [11.15, 55.35, 23.7, 69.0], userInteraction: false,
    } });

    await waitFor(() => expect(screen.getByLabelText('Visa min position')).toBeTruthy());
    await fireEvent.press(screen.getByLabelText('Visa min position'));
    // The flight is under way, so the same disc now offers the way back.
    expect(screen.getByLabelText('Återställ kartan – visa hela Sverige')).toBeTruthy();
  }), MAP_RENDER_TIMEOUT);

  // The reset disc leaves the screen the moment the camera lands home. A screen reader's
  // focus was on it — so it is handed to the cog, or it falls to the top of the screen.
  it('hands screen-reader focus to the cog when a pressed reset leaves the screen', async () => atQuietHour(async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
    try {
      await renderSettled(withProviders(<Bonetider />));
      const settle = (zoom: number, userInteraction: boolean) =>
        fireEvent(screen.getByTestId('sweden-map'), 'regionDidChange', {
          nativeEvent: { zoom, bounds: [11.15, 55.35, 23.7, 69.0], userInteraction },
        });
      await settle(4.5, false);

      // Panning back home by hand: the disc goes, but nobody's focus was on it.
      await settle(6, true);
      await settle(4.5, true);
      expect(screen.queryByLabelText('Återställ kartan – visa hela Sverige')).toBeNull();
      expect(focus).not.toHaveBeenCalled();

      await settle(6, true);
      await fireEvent.press(screen.getByLabelText('Återställ kartan – visa hela Sverige'));
      await settle(4.5, false);
      expect(screen.queryByLabelText('Återställ kartan – visa hela Sverige')).toBeNull();
      expect(focus).toHaveBeenCalledWith(expect.anything(), 'focus');
    } finally {
      focus.mockRestore();
    }
  }), MAP_RENDER_TIMEOUT);

  it.each([
    { zoom: 5, bounds: [11.15, 55.35, 23.7, 69.0] },
    { zoom: 4.5, bounds: [13.15, 55.35, 25.7, 69.0] },
  ])('offers reset after a manual camera change: %j', async (view) => atQuietHour(async () => {
    await renderSettled(withProviders(<Bonetider />));
    const settle = async (zoom: number, bounds: number[], userInteraction: boolean) => {
      await fireEvent(screen.getByTestId('sweden-map'), 'regionDidChange', {
        nativeEvent: { zoom, bounds, userInteraction },
      });
    };
    await settle(4.5, [11.15, 55.35, 23.7, 69.0], false);
    expect(screen.queryByLabelText('Återställ kartan – visa hela Sverige')).toBeNull();
    await settle(view.zoom, view.bounds, true);
    expect(screen.getByLabelText('Återställ kartan – visa hela Sverige')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Återställ kartan – visa hela Sverige'));
    await settle(4.5, [11.15, 55.35, 23.7, 69.0], false);
    expect(screen.queryByLabelText('Återställ kartan – visa hela Sverige')).toBeNull();
  }), MAP_RENDER_TIMEOUT);

  it('temporarily looks up a held place, drags to another and restores the scrubbed view', async () => {
    const appState = Object.getOwnPropertyDescriptor(AppState, 'currentState')!;
    Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' });
    try {
      await renderSettled(withProviders(<Bonetider />));
      const map = screen.getByTestId('sweden-map');
      await fireEvent(map, 'regionDidChange', { nativeEvent: {
        zoom: 4.5, bounds: [11.15, 55.35, 23.7, 69.0], userInteraction: false,
      } });
      const dock = () => oneOfType(PrayerDock, 'prayer dock').props;
      await act(() => dock().clock.setFraction(0.6));
      const initial = dock();
      // A late map event while the reader is touching Settings must not
      // switch the dock to coordinates. A fresh hold on the map still works.
      const down = { nativeEvent: { touches: [{}] } };
      await fireEvent(map, 'touchStart', down);
      const remote = { nativeEvent: { point: [340, 42], lngLat: [35, 75] } };
      await fireEvent(map, 'longPress', remote);
      expect(dock().locationLabel).toBe('75,00° N, 35,00° O');
      await fireEvent(screen.getByLabelText('Inställningar'), 'touchStartCapture', down);
      await fireEvent(map, 'longPress', remote);
      expect(dock().locationLabel).toBe(initial.locationLabel);
      await fireEvent(map, 'touchStart', down);
      await fireEvent(map, 'touchEnd');
      await fireEvent(map, 'longPress', remote);
      expect(dock().locationLabel).toBe(initial.locationLabel);
      expect(dock().times).toBe(initial.times);
      await fireEvent(map, 'touchStart', down);
      const point = [180, 380];
      await fireEvent(map, 'longPress', { nativeEvent: { point, lngLat: [15.2134, 59.2741] } });
      expect(dock().locationLabel).toBe('Örebro');
      expect(dock().times.dhuhr.getTime()).not.toBe(initial.times.dhuhr.getTime());
      await fireEvent(map, 'touchMove', { nativeEvent: { locationX: 60, locationY: 300, touches: [{}] } });
      await waitFor(() => expect(dock().locationLabel).not.toBe('Örebro'));
      await fireEvent(map, 'touchEnd');
      expect(dock().times).toBe(initial.times);
      expect(dock().clock.now).toBe(initial.clock.now);
      expect(dock().clock.mode).toBe('scrub');
    } finally {
      Object.defineProperty(AppState, 'currentState', appState);
    }
  });

  // The Jest router records navigation without mounting routes. Keep the map
  // mounted under the sheet and give focus back only after dismissal.
  const focus = () => jest.spyOn(ExpoRouter, 'useIsFocused');
  let mapFocus: ReturnType<typeof focus> | undefined;
  afterEach(() => {
    mapFocus?.mockRestore();
    mapFocus = undefined;
  });

  async function openSearch() {
    await fireEvent.press(screen.getByLabelText('Sök bönetider på en annan ort'));
    expect(router.navigate).toHaveBeenLastCalledWith('/sok-plats');
    mapFocus ??= focus();
    mapFocus.mockReturnValue(false);
    await screen.rerender(withProviders(<><Bonetider /><SokPlats /></>));
  }

  async function returnFromSearch(dismissToMap = true) {
    if (dismissToMap) expect(router.dismissTo).toHaveBeenLastCalledWith('/bonetider');
    mapFocus?.mockReturnValue(true);
    await screen.rerender(withProviders(<Bonetider />));
  }

  it('searches for prayer times without changing the saved location', async () => withPlatform('android', async () => {
    await renderSettled(withProviders(<Bonetider />));
    const dock = () => oneOfType(PrayerDock, 'prayer dock').props;
    const initial = dock();
    const stored = await AsyncStorage.getItem(SETTINGS_KEY);
    await openSearch();
    await fireEvent.changeText(screen.getByLabelText('Sök ort eller län'), 'umea');
    await fireEvent.press(screen.getByRole('button', { name: /^Umeå,/ }));
    expect(dock().locationLabel).toBe(initial.locationLabel);
    await returnFromSearch();
    await waitFor(() => expect(dock().locationLabel).toBe('Umeå'), { timeout: 3000 });
    expect(await AsyncStorage.getItem(SETTINGS_KEY)).toBe(stored);
    await fireEvent.press(screen.getByLabelText('Tillbaka till kartan'));
    await waitFor(() => expect(dock().times).toBe(initial.times), { timeout: 3000 });
  }));

  it('compares a selected prayer with the same home prayer after city arrival', async () => atQuietHour(async () => {
    const window = Dimensions.get('window');
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({
      ...DEFAULT_SETTINGS, locationMode: 'manual',
      manualLocation: { name: 'Stockholm', latitude: 59.3293, longitude: 18.0686 },
    }));
    try {
      Dimensions.set({ window: { ...window, width: 430, fontScale: 1 } });
      await renderSettled(withProviders(<Bonetider />));
      const dock = () => oneOfType(PrayerDock, 'prayer dock').props;
      const home = dock().times.dhuhr.getTime();
      await openSearch();
      await fireEvent.changeText(screen.getByLabelText('Sök ort eller län'), 'Göteborg');
      await fireEvent.press(screen.getByRole('button', { name: /^Göteborg,/ }));
      await returnFromSearch();
      await waitFor(() => expect(dock().locationLabel).toBe('Göteborg'), { timeout: 3000 });
      const at = dock().times.dhuhr.getTime();
      await act(() => dock().onPrayer({ key: 'dhuhr', at }));
      const difference = Math.round((at - home) / 60000);
      expect(screen.getByText(`Ẓuhr ${difference} min senare än i Stockholm`)).toBeTruthy();
      await act(() => Dimensions.set({ window: { ...window, width: 320, fontScale: 1.5 } }));
      expect(screen.queryByText(/min senare än i Stockholm/)).toBeNull();
      expect(screen.getByText('Visar Göteborg')).toBeTruthy();
    } finally {
      await act(() => Dimensions.set({ window }));
    }
  }));

  it('returns from the iOS city sheet without selecting a city', async () => {
    await withPlatform('ios', async () => {
      await renderSettled(withProviders(<Bonetider />));
      const search = 'Sök bönetider på en annan ort';
      const button = screen.getByRole('button', { name: search });
      expect(button.props.accessibilityShowsLargeContentViewer).toBe(true);
      expect(button.props.accessibilityLargeContentTitle).toBe(search);
      const moon = screen.getByRole('button', { name: /^Månen –/ });
      expect(moon.props.accessibilityLargeContentTitle).toBe('Månen');
      await openSearch();
      expect(screen.getByRole('header', { name: 'Sök ort' })).toBeTruthy();
      const close = screen.getByRole('button', { name: 'Stäng' });
      expect(StyleSheet.flatten(close.props.style)).toMatchObject({ height: 56, paddingHorizontal: 16 });
      await fireEvent.press(close);
      expect(router.back).toHaveBeenCalledTimes(1);
      await returnFromSearch(false);

      await openSearch();
      await fireEvent(screen.getByTestId('prayer-place-search-content'), 'accessibilityEscape');
      await returnFromSearch();
      expect(screen.queryByTestId('city-preview-status')).toBeNull();
      expect(button).toBeEnabled();
    });
  });

  it.each(['qibla', 'manen', 'calendar'])('opens the %s widget shortcut from the map', async target => onForegroundMap(async flushFrame => {
    const params = jest.mocked(useLocalSearchParams);
    params.mockReturnValue({ shortcut: target });
    try {
      await renderSettled(withProviders(<Bonetider />));
      await flushFrame();
      expect(router.setParams).toHaveBeenCalledWith({ shortcut: undefined, calendar: undefined });
      if (target === 'calendar') expect(router.setParams).toHaveBeenCalledWith({ calendar: 'open' });
      else expect(router.push).toHaveBeenCalledWith(target === 'qibla' ? '/qibla' : '/manen');
    } finally {
      params.mockReturnValue({});
    }
  }));

  it('returns to live time when a widget tap interrupts an in-app prayer preview', async () => onForegroundMap(async flushFrame => {
    const params = jest.mocked(useLocalSearchParams);
    params.mockReturnValue({});
    try {
      await renderSettled(withProviders(<Bonetider />));
      const dock = () => oneOfType(PrayerDock, 'prayer dock').props;
      await act(() => dock().onPrayer({ key: 'dhuhr', at: dock().times.dhuhr.getTime() }));
      expect(dock().clock.mode).toBe('scrub');
      await act(() => dock().onStepPrayer(-1));
      expect(dock().clock.now).toBe(dock().times.fajr.getTime());
      await act(() => dock().onStepPrayer(1));
      expect(dock().clock.now).toBe(dock().times.dhuhr.getTime());

      params.mockReturnValue({ shortcut: 'times' });
      await screen.rerender(withProviders(<Bonetider />));
      await flushFrame();
      expect(router.setParams).toHaveBeenCalledWith({ shortcut: undefined, calendar: undefined });
      expect(dock().clock.mode).toBe('live');
      expect(dock().clock.dayOffset).toBe(0);
      expect(screen.queryByLabelText('Återgå till nu')).toBeNull();
    } finally {
      params.mockReturnValue({});
    }
  }));

  it('returns from a city and day preview in one press without changing the saved location', async () => withPlatform('ios', async () => {
    await renderSettled(withProviders(<Bonetider />));
    const dock = () => oneOfType(PrayerDock, 'prayer dock').props;
    const local = dock().locationLabel;
    await openSearch();
    await fireEvent.changeText(screen.getByLabelText('Sök ort eller län'), 'umea');
    await fireEvent.press(screen.getByRole('button', { name: /^Umeå,/ }));
    expect(dock().locationLabel).toBe(local);
    await returnFromSearch();
    await waitFor(() => expect(dock().locationLabel).toBe('Umeå'), { timeout: 3000 });
    // A native swipe can dismiss a second search without calling a JS close handler.
    await openSearch();
    expect(screen.getByRole('button', { name: /^Umeå,/, selected: true })).toBeTruthy();
    await returnFromSearch(false);
    expect(dock().locationLabel).toBe('Umeå');
    await fireEvent(screen.getByLabelText('Visa alla bönetider'), 'accessibilityTap');
    await fireEvent.press(screen.getByLabelText('Nästa dag'));
    expect(dock().clock.dayOffset).toBe(1);
    await fireEvent.press(screen.getByLabelText('Här och nu. Tillbaka till din plats.'));
    expect(dock().locationLabel).toBe(local);
    expect(dock().clock.mode).toBe('live');
    expect(dock().clock.dayOffset).toBe(0);
    expect(screen.queryByTestId('city-preview-status')).toBeNull();
  }), MAP_RENDER_TIMEOUT);

  it('restores the live local timetable when a countdown opens over a city and date preview', async () => withPlatform('android', async () => {
    // A live reminder can be tapped while yesterday or another town is still on screen.
    await renderSettled(withProviders(<Bonetider />));
    const dock = () => oneOfType(PrayerDock, 'prayer dock').props;
    const local = dock().locationLabel;
    await openSearch();
    await fireEvent.changeText(screen.getByLabelText('Sök ort eller län'), 'umea');
    await fireEvent.press(screen.getByRole('button', { name: /^Umeå,/ }));
    expect(dock().locationLabel).toBe(local);
    await returnFromSearch();
    await waitFor(() => expect(dock().locationLabel).toBe('Umeå'), { timeout: 3000 });
    await fireEvent(screen.getByLabelText('Visa alla bönetider'), 'accessibilityTap');
    await fireEvent.press(screen.getByLabelText('Föregående dag'));
    await fireEvent.press(screen.getByTestId('prayer-dock-date'));
    expect(dock().locationLabel).toBe('Umeå');
    expect(dock().clock.mode).toBe('scrub');
    expect(screen.getByTestId('calendar-header')).toBeTruthy();

    const onUrl = jest.mocked(Linking).addEventListener.mock.calls.find(([type]) => type === 'url')?.[1];
    if (!onUrl) throw new Error('The mounted map must receive warm countdown links.');
    await act(() => { onUrl({ url: 'islamse:///manen' }); });
    expect(dock().clock.mode).toBe('scrub');
    await act(() => { onUrl({ url: 'islamse:///countdown/prayer-times' }); });
    expect(dock().locationLabel).toBe(local);
    expect(dock().clock.mode).toBe('live');
    expect(screen.queryByTestId('calendar-header')).toBeNull();
  }));

  it('gives the search and the city preview independent accessibility controls', async () => {
    await withPlatform('android', async () => {
      await renderSettled(withProviders(<Bonetider />));
      const search = 'Sök bönetider på en annan ort';
      await openSearch();
      await fireEvent.changeText(screen.getByLabelText('Sök ort eller län'), 'Göteborg');
      await fireEvent.press(screen.getByRole('button', { name: /^Göteborg,/ }));
      await returnFromSearch();
      await waitFor(() => expect(screen.getByLabelText(/^Visar Göteborg, Fajr /)).toBeTruthy(), { timeout: 3000 });
      expect(screen.getByRole('button', { name: search })).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Tillbaka till kartan' }));
      expect(screen.queryByTestId('city-preview-status')).toBeNull();
      expect(screen.getByRole('button', { name: search })).toBeTruthy();
    });
  });

  // Back used to leave the app with another city's timetable still showing.
  it('uses Android back to end a place preview and releases it on the live map', async () => withPlatform('android', async () => {
    const remove = jest.fn();
    const listen = jest.spyOn(BackHandler, 'addEventListener').mockReturnValue({ remove });
    try {
      await renderSettled(withProviders(<Bonetider />));
      expect(listen).not.toHaveBeenCalled();
      await openSearch();
      await fireEvent.changeText(screen.getByLabelText('Sök ort eller län'), 'umea');
      await fireEvent.press(screen.getByRole('button', { name: /^Umeå,/ }));
      await returnFromSearch();
      await waitFor(() => expect(screen.getByTestId('city-preview-status')).toBeTruthy());
      await fireEvent(screen.getByLabelText('Visa alla bönetider'), 'accessibilityTap');
      const back = listen.mock.calls.at(-1)?.[1];
      expect(back).toBeDefined();
      await act(() => { expect(back?.({ type: 'hardwareBackPress', timeStamp: 0 })).toBe(true); });
      expect(screen.queryByTestId('city-preview-status')).toBeNull();
      expect(screen.getByLabelText('Dölj bönetider')).toBeTruthy();
      await fireEvent(screen.getByLabelText('Dölj bönetider'), 'accessibilityTap');
      await waitFor(() => expect(remove).toHaveBeenCalled(), { timeout: 3000 });
    } finally {
      listen.mockRestore();
    }
  }));

  it('switches the live summary at sunrise without treating it as a prayer', async () => {
    const appState = Object.getOwnPropertyDescriptor(AppState, 'currentState')!;
    Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' });
    jest.useFakeTimers({ now: Date.parse('2026-04-10T07:00:00+02:00') });
    try {
      await renderSettled(withProviders(<Bonetider />));
      const dock = () => oneOfType(PrayerDock, 'prayer dock').props;
      const sunrise = dock().times.sunrise.getTime();
      jest.setSystemTime(sunrise - 1000);
      await act(() => dock().clock.reset());
      expect(screen.getByText('Fajr slutar')).toBeTruthy();
      expect(dock().next.key).toBe('dhuhr');
      expect(dock().summary.at).toBe(sunrise);
      await act(async () => { jest.advanceTimersByTime(1000); });
      expect(screen.queryByText('Fajr slutar')).toBeNull();
      expect(dock().summary.key).toBe('dhuhr');
      await act(() => dock().clock.previewInstant(sunrise - 1000));
      expect(screen.queryByText('Fajr slutar')).toBeNull();
    } finally {
      Object.defineProperty(AppState, 'currentState', appState);
      jest.useRealTimers();
    }
  });

  it('pulses at the user location for an arrival from the previous timetable', async () => {
    const at = Date.parse('2026-06-15T00:36:00+02:00');
    const appState = Object.getOwnPropertyDescriptor(AppState, 'currentState')!;
    Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' });
    jest.useFakeTimers({ now: at - 1000 });
    // Yesterday's timetable, with its ʿIshāʾ after midnight.
    const compute = prayerTimes.computePrayerTimes;
    const timetable = jest.spyOn(prayerTimes, 'computePrayerTimes').mockImplementation((place, date, settings) => {
      const times = compute(place, date, settings);
      return date.getDate() === 14 ? Object.assign(Object.create(Object.getPrototypeOf(times)), times, { isha: new Date(at) }) : times;
    });
    try {
      await renderSettled(withProviders(<Bonetider />));
      const map = screen.getByTestId('sweden-map');
      await fireEvent(map, 'regionDidChange', { nativeEvent: {
        zoom: 4.5, bounds: [11.15, 55.35, 23.7, 69.0], userInteraction: false,
      } });
      await fireEvent(map, 'didFinishRenderingMapFully');
      const props = () => oneOfType(SolarSkiaOverlay, 'solar overlay').props;
      expect(props().arrival).toBeNull();
      expect(props().nextKey).toBeNull();
      expect(screen.getByLabelText('om mindre än 1 min')).toBeTruthy();
      await act(async () => { jest.advanceTimersByTime(1000); });
      expect(props().arrival).toEqual({ prayer: 'isha', id: at });
      // It has just begun, and keeps the headline and its line for ten minutes.
      expect(props().nextKey).toBe('isha');
      expect(screen.getByLabelText('nu')).toBeTruthy();
      await act(async () => { jest.advanceTimersByTime(6 * 60_000); });
      expect(props().arrival).toBeNull();
      expect(props().nextKey).toBe('isha');
      await act(async () => { jest.advanceTimersByTime(4 * 60_000); });
      expect(props().nextKey).toBe('fajr');
      expect(screen.getByLabelText('om 1 tim 59 min')).toBeTruthy();
    } finally {
      Object.defineProperty(AppState, 'currentState', appState);
      timetable.mockRestore();
      jest.useRealTimers();
    }
  });

  it('explains a tapped qibla arc and a prayer contour', async () => onForegroundMap(async flushFrame => {
    // ⚠️ THIS TEST NEEDS A PRAYER TO BE HAPPENING SOMEWHERE IN SWEDEN. A prayer line is the
    // level-0 contour of (prayerTime − now), so it exists only where that prayer falls at
    // this instant: each one sweeps the country's longitudes in roughly fifty minutes and is
    // absent in between. On the real wall clock the test therefore passed by day and failed
    // at 00:25 on an unchanged commit (2026-09-12) — after ʿIshāʾ and before Fajr no line
    // crosses the country, so the overlay had nothing to tap and was right not to. Pin the
    // instant rather than weaken the assertion; midday is mid-Ẓuhr-sweep. The grid cache is
    // keyed per day, and tests above have already filled it for the real one.
    jest.useFakeTimers({ now: PINNED_MIDDAY, doNotFake: [...REAL_TIMER_APIS] });
    __resetGridCache();
    try {
      await renderSettled(withProviders(<Bonetider />));
      const map = screen.getByTestId('sweden-map');
      await fireEvent(map, 'regionDidChange', { nativeEvent: {
        zoom: 4.5, bounds: [11.15, 55.35, 23.7, 69.0], userInteraction: false,
      } });
      // The lines are drawn only once the basemap has (see the launch-order tests below).
      await fireEvent(map, 'didFinishRenderingMapFully');
      const overlay = oneOfType(SolarSkiaOverlay, 'solar overlay');
      const props = overlay.props;
      const from = { longitude: props.userPoint[0], latitude: props.userPoint[1] };
      const arcPoint = greatCirclePoints(from, KAABA, 96)[5]!;
      const qiblaPoint = project(arcPoint[0], arcPoint[1], props.camera.value);
      await fireEvent.press(map, { nativeEvent: { point: [qiblaPoint.x, qiblaPoint.y], lngLat: arcPoint } });
      await flushFrame();
      expect(screen.getByText(/Linjen visar qibla.*km/)).toBeTruthy();

      const line = props.lines.find((item: { polylines: number[][][] }) => item.polylines[0]?.length);
      expect(line).toBeDefined();
      const coordinate = line.polylines[0][1];
      const prayerPoint = project(coordinate[0], coordinate[1], props.camera.value);
      await fireEvent.press(map, { nativeEvent: { point: [prayerPoint.x, prayerPoint.y], lngLat: coordinate } });
      await flushFrame();
      expect(screen.getByText(/(börjar|går upp) nu (vid|längs) .*\d/)).toBeTruthy();
    } finally {
      jest.useRealTimers();
      __resetGridCache();
    }
  }), MAP_RENDER_TIMEOUT);

  // THE BUG THIS GUARDS (Sentry ISLAM-SE-J and ISLAM-SE-K, 1.3.3, iPhone SE 2nd gen): the app
  // froze at launch until it was killed. MapLibre compiles its Metal shaders on the iOS main
  // thread as its layers first draw, and a Skia canvas mounted at the same moment starts
  // Skia's GPU device and its pipeline warmup, whose compiles queue ahead of MapLibre's on
  // the process's one Metal compiler connection. The fix is the order: no Skia canvas on the
  // map screen until the basemap has drawn its first full view. The camera settling is not
  // enough — it lands long before the tiles have, which is how 1.3.3 mounted the wash.
  it('starts no Skia canvas on the map until the basemap has drawn its first full view', async () => atQuietHour(async () => {
    await renderSettled(withProviders(<Bonetider />));
    const map = screen.getByTestId('sweden-map');
    await fireEvent(map, 'regionDidChange', { nativeEvent: {
      zoom: 4.5, bounds: [11.15, 55.35, 23.7, 69.0], userInteraction: false,
    } });

    // jest.setup mocks every Skia container (Canvas, Group, Fill) as one component, so this
    // counts all of them: none may be mounted yet.
    expect(allOfType(Canvas)).toHaveLength(0);
    expect(allOfType(SolarSkiaOverlay)).toHaveLength(0);
    // A pill names a line, so the pills wait with the lines.
    expect(allOfType(MapMarkersOverlay)).toHaveLength(0);
    // The Moon disc is not held back, only drawn without Skia meanwhile.
    expect(oneOfType(MoonDisc, 'nav moon').props.staticIcon).toBe(true);

    await fireEvent(map, 'didFinishRenderingMapFully');
    expect(allOfType(SolarSkiaOverlay)).toHaveLength(1);
    expect(allOfType(MapMarkersOverlay)).toHaveLength(1);
    expect(oneOfType(MoonDisc, 'nav moon').props.staticIcon).toBe(false);
  }), MAP_RENDER_TIMEOUT);

  // The canvas waited for first paint, but its country-wide lattice still held
  // up JS while MapLibre was trying to deliver that paint.
  it('builds the prayer grid only when the basemap can show the resulting contours', async () => atQuietHour(async () => {
    __resetGridCache();
    const build = jest.spyOn(field, 'buildGrid');
    try {
      await renderSettled(withProviders(<Bonetider />));
      const map = screen.getByTestId('sweden-map');
      await fireEvent(map, 'regionDidChange', { nativeEvent: {
        zoom: 4.5, bounds: [11.15, 55.35, 23.7, 69.0], userInteraction: false,
      } });
      expect(build).not.toHaveBeenCalled();
      await fireEvent(map, 'didFinishRenderingMapFully');
      expect(build).toHaveBeenCalledTimes(1);
      expect(allOfType(MapMarkersOverlay)).toHaveLength(1);
    } finally {
      build.mockRestore();
    }
  }), MAP_RENDER_TIMEOUT);

  // A map that never completes must not keep the lines away for good: the reveal cover's
  // safety net (or a failed style, or the offline notice — see map-offline-notice.test)
  // opens the same latch, and nothing closes it again.
  it('starts Skia when the basemap fails, and keeps it once started', async () => atQuietHour(async () => {
    await renderSettled(withProviders(<Bonetider />));
    const map = screen.getByTestId('sweden-map');
    await fireEvent(map, 'regionDidChange', { nativeEvent: {
      zoom: 4.5, bounds: [11.15, 55.35, 23.7, 69.0], userInteraction: false,
    } });
    await fireEvent(map, 'didFailLoadingMap');
    expect(allOfType(SolarSkiaOverlay)).toHaveLength(1);

    await fireEvent(map, 'didFinishLoadingStyle');
    await fireEvent(map, 'didFinishRenderingMapFully');
    expect(allOfType(SolarSkiaOverlay)).toHaveLength(1);
  }), MAP_RENDER_TIMEOUT);

  it('previews a tapped city label and returns to the local timetable', async () => atQuietHour(() =>
    onForegroundMap(async flushFrame => {
      await renderSettled(withProviders(<Bonetider />));
      const map = screen.getByTestId('sweden-map');
      await fireEvent(map, 'regionDidChange', { nativeEvent: { zoom: 4.5, bounds: [11, 55, 24, 69] } });
      await fireEvent(map, 'didFinishRenderingMapFully');
      const location = () => oneOfType(PrayerDock, 'prayer dock').props.locationLabel;
      const local = location();
      queryGlyphs.mockResolvedValueOnce([{
        properties: { class: 'city', name: 'Umeå' },
        geometry: { type: 'Point', coordinates: [20.26, 63.83] },
      }]);
      await fireEvent.press(map, { nativeEvent: { point: [260, 335], lngLat: [20.5, 63.83] } });
      await flushFrame();
      await waitFor(() => expect(location()).toBe('Umeå'), { timeout: 3000 });
      await fireEvent.press(screen.getByLabelText('Tillbaka till kartan'));
      await waitFor(() => expect(location()).toBe(local), { timeout: 3000 });
    })));

  it('preserves the zoomed map when the prayer dock opens, grows and closes', async () =>
    onForegroundMap(async () => {
      await renderSettled(withProviders(<Bonetider />));
      const map = screen.getByTestId('sweden-map');
      await fireEvent(map, 'regionDidChange', { nativeEvent: {
        zoom: 12, bounds: [18, 59, 18.02, 59.02], userInteraction: true,
      } });
      await fireEvent(map, 'didFinishRenderingMapFully');
      const camera = () => first(hostsOfType('Camera'), 'camera').props.initialViewState;
      const initial = camera();
      const native = NativeCamera as unknown as { __last: Record<string, jest.Mock> };
      const api = native.__last;
      for (const move of Object.values(api)) move.mockClear();
      const toggle = () => fireEvent(screen.getByTestId('prayer-dock-toggle'), 'accessibilityTap');
      await toggle();
      await fireEvent(screen.getByTestId('dock-schedule'), 'layout', { nativeEvent: { layout: { height: 720 } } });
      expect(camera()).toEqual(initial);
      await toggle();
      expect(camera()).toEqual(initial);
      expect(native.__last).toBe(api);
      for (const move of Object.values(api)) expect(move).not.toHaveBeenCalled();
    }));

  it('nudges a covered mosque above its card once and leaves the zoom alone', async () =>
    onForegroundMap(async flushFrame => {
      await renderSettled(withProviders(<Bonetider />));
      const map = screen.getByTestId('sweden-map');
      const { lng, lat, id } = first(getMosques(), 'mosque');
      await fireEvent(map, 'regionDidChange', { nativeEvent: {
        zoom: 12, bounds: [lng - 0.01, lat - 0.01, lng + 0.01, lat + 0.01],
      } });
      await fireEvent(map, 'didFinishRenderingMapFully');
      const { camera } = oneOfType(SolarSkiaOverlay, 'solar overlay').props;
      const { x, y } = project(lng, lat, camera.value);
      queryGlyphs.mockResolvedValueOnce([{ properties: { id, sort: 1 } }]);
      await fireEvent.press(map, { nativeEvent: { point: [x, y], lngLat: [lng, lat] } });
      await flushFrame();
      const { easeTo } = (NativeCamera as unknown as { __last: { easeTo: jest.Mock } }).__last;
      easeTo.mockClear();
      const layout = { x: 16, y: y - 40, width: camera.value.width - 32, height: 210 };
      const measure = () => oneOfType(PlaceCard, 'place card').props.onLayout({ nativeEvent: { layout } });
      await act(measure);
      await act(measure);
      expect(easeTo).toHaveBeenCalledTimes(1);
      expect(easeTo).toHaveBeenCalledWith(expect.objectContaining({ zoom: 12 }));
    }));

  // ISLAM-SE-D/Q: source handlers make the binding query both sources synchronously
  // inside the native recognizer, even for misses. Keep collision-aware glyph hits.
  it('queries just the drawn glyphs after a settled city tap', async () => onForegroundMap(async (flushFrame) => {
    await renderSettled(withProviders(<Bonetider />));
    const map = screen.getByTestId('sweden-map');
    const sources = () => hostsOfType('GeoJSONSource').filter((s) => ['mosques', 'burial-grounds'].includes(s.props.id));
    const settle = (zoom: number) => fireEvent(map, 'regionDidChange', { nativeEvent: {
      zoom, bounds: [17.6, 59.1, 18.6, 59.6], userInteraction: true,
    } });
    const tap = () => fireEvent.press(map, { nativeEvent: { point: [80, 100], lngLat: [18, 59] } });

    expect(sources()).toHaveLength(0);
    await fireEvent(map, 'didFinishRenderingMapFully');
    expect(sources()).toHaveLength(2);
    await settle(4.5);
    await tap();
    await flushFrame();
    expect(queryGlyphs).toHaveBeenCalledWith([[74, 94], [86, 106]], { layers: ['label_city'] });
    queryGlyphs.mockClear();
    await settle(8);
    for (const source of sources()) expect(source.props.onPress).toBeUndefined();
    await tap();
    expect(queryGlyphs).not.toHaveBeenCalled();
    await flushFrame();
    expect(queryGlyphs).toHaveBeenCalledTimes(1);
    expect(queryGlyphs).toHaveBeenCalledWith([[66, 86], [94, 114]], {
      layers: ['mosque-symbols', 'burial-ground-symbols', 'label_city', 'label_town'],
    });

    const scrubber = allOfType(GestureDetector).map((detector) => detector.props.gesture)
      .find((gesture) => gesture.config?.minDistance === 0).config;
    await act(() => scrubber.onBegin({ x: 40 }));
    await tap();
    await flushFrame();
    expect(queryGlyphs).toHaveBeenCalledTimes(1);
    await act(() => scrubber.onFinalize());

    await tap();
    await fireEvent(map, 'regionWillChange', { nativeEvent: {} });
    await tap();
    await flushFrame();
    expect(queryGlyphs).toHaveBeenCalledTimes(1);
    await settle(6.9);
    await tap();
    await flushFrame();
    expect(queryGlyphs).toHaveBeenCalledTimes(2);
    expect(queryGlyphs).toHaveBeenLastCalledWith(expect.anything(), { layers: ['label_city'] });
  }), MAP_RENDER_TIMEOUT);

  it('dismisses the schedule on map touch-up and consumes the delayed native press', async () => onForegroundMap(async flushFrame => {
    await renderSettled(withProviders(<Bonetider />));
    const map = screen.getByTestId('sweden-map');
    await fireEvent(map, 'didFinishRenderingMapFully');
    await fireEvent(map, 'regionDidChange', { nativeEvent: { zoom: 12, bounds: [17, 59, 18, 60] } });
    await fireEvent(screen.getByLabelText('Visa alla bönetider'), 'accessibilityTap');
    const touch = (pageX: number, count = 1) => ({ nativeEvent: { pageX, pageY: 90, touches: Array(count).fill({}) } });
    const down = async () => {
      await fireEvent(map, 'touchStartCapture', touch(80));
      await fireEvent(map, 'touchStart', touch(80));
    };
    await down();
    await fireEvent(map, 'touchMove', touch(125));
    await fireEvent(map, 'touchEnd', touch(80, 0));
    await down();
    await fireEvent(map, 'touchStart', touch(100, 2));
    await fireEvent(map, 'touchEnd', touch(80, 0));
    await down();
    await fireEvent(map, 'touchCancel');
    expect(screen.getByLabelText('Dölj bönetider')).toBeTruthy();
    await down();
    await fireEvent(map, 'touchEnd', touch(82, 0));
    expect(screen.getByLabelText('Visa alla bönetider')).toBeTruthy();
    const press = () => fireEvent.press(map, { nativeEvent: { point: [82, 90], lngLat: [18, 59] } });
    await press();
    await flushFrame();
    expect(queryGlyphs).not.toHaveBeenCalled();
    await down();
    await fireEvent(map, 'touchEnd', touch(82, 0));
    await press();
    await flushFrame();
    expect(queryGlyphs).toHaveBeenCalledTimes(1);
  }), MAP_RENDER_TIMEOUT);

  // Android confirms a single tap after waiting for a double tap. A finger that
  // stops a fling can therefore produce its press after the camera has settled.
  it('uses a touch during a fling only to stop the map', async () => onForegroundMap(async (flushFrame) => {
    await renderSettled(withProviders(<Bonetider />));
    const map = screen.getByTestId('sweden-map');
    const region = { nativeEvent: { zoom: 12, bounds: [17, 59, 18, 60] } };
    const mosque = first(getMosques(), 'mosque');
    const down = () => fireEvent(map, 'touchStartCapture', { nativeEvent: { timestamp: 0 } });
    const press = () => fireEvent.press(map, { nativeEvent: { point: [90, 120], lngLat: [mosque.lng, mosque.lat] } });
    await fireEvent(map, 'didFinishRenderingMapFully');
    await fireEvent(map, 'regionDidChange', region);
    await fireEvent(map, 'regionWillChange', region);
    await down();
    await fireEvent(map, 'regionDidChange', region);
    await press();
    await flushFrame();
    expect(queryGlyphs).not.toHaveBeenCalled();

    queryGlyphs.mockResolvedValueOnce([{ properties: { id: mosque.id, sort: 1 } }]);
    await down();
    await press();
    await flushFrame();
    expect(queryGlyphs).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText(`Vägbeskrivning till ${mosque.name}`)).toBeTruthy();
  }));

  // A glyph hit bypassed the background handler and left the previous tap's
  // line explanation on screen alongside the new place card.
  it('replaces a line explanation with the selected place card', async () => onForegroundMap(async (flushFrame) => {
    await renderSettled(withProviders(<Bonetider />));
    const map = screen.getByTestId('sweden-map');
    await fireEvent(map, 'regionDidChange', { nativeEvent: { zoom: 12, bounds: [17, 59, 19, 60] } });
    await fireEvent(map, 'didFinishRenderingMapFully');
    const { userPoint, camera } = oneOfType(SolarSkiaOverlay, 'solar overlay').props;
    const [lng, lat] = userPoint;
    await fireEvent(map, 'regionDidChange', { nativeEvent: {
      zoom: 12, bounds: [lng - 0.1, lat - 0.1, lng + 0.1, lat + 0.1],
    } });
    const { x, y } = project(lng, lat, camera.value);
    queryGlyphs.mockResolvedValueOnce([]);
    await fireEvent.press(map, { nativeEvent: { point: [x, y], lngLat: userPoint } });
    await flushFrame();
    expect(screen.getByText(/Linjen visar qibla/)).toBeTruthy();

    const mosque = first(getMosques(), 'mosque');
    queryGlyphs.mockResolvedValueOnce([{ properties: { id: mosque.id, sort: 1 } }]);
    await fireEvent.press(map, { nativeEvent: { point: [90, 120], lngLat: [mosque.lng, mosque.lat] } });
    await flushFrame();
    expect(screen.getByLabelText(`Vägbeskrivning till ${mosque.name}`)).toBeTruthy();
    expect(screen.queryByText(/Linjen visar qibla/)).toBeNull();
  }));

  // Both layers can intersect one tap. Keep the top source, then its nearest
  // visible feature; a later miss also supersedes a still-pending hit.
  it('resolves overlapping glyph hits and ignores a superseded result', async () => onForegroundMap(async (flushFrame) => {
    await renderSettled(withProviders(<Bonetider />));
    const map = screen.getByTestId('sweden-map');
    await fireEvent(map, 'didFinishRenderingMapFully');
    await fireEvent(map, 'regionDidChange', { nativeEvent: { zoom: 12, bounds: [17, 59, 18, 60] } });
    const [near, far] = getMosques();
    if (!near || !far) throw new Error('The overlapping glyph case needs two mosque records');
    const hits = [
      { properties: { id: first(getBurialGrounds(), 'burial ground').id } },
      { properties: { id: far.id, sort: 1 } },
      { properties: { id: near.id, sort: 2 } },
    ];
    const tap = () => fireEvent.press(map, { nativeEvent: { point: [90, 120], lngLat: [near.lng, near.lat] } });
    const card = () => screen.queryByLabelText(`Vägbeskrivning till ${near.name}`);
    queryGlyphs.mockResolvedValueOnce(hits);
    await tap();
    await flushFrame();
    expect(card()).toBeTruthy();

    let finish!: (features: typeof hits) => void;
    queryGlyphs.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    await tap();
    await flushFrame();
    await tap();
    await flushFrame();
    expect(card()).toBeNull();
    await act(() => finish(hits));
    expect(card()).toBeNull();
  }));

  it('makes the place name, identifying line and address available to native text selection', async () => {
    await render(<PlaceCard title="Kyrkogården" subtitle="Kvarter 18" meta="Parkvägen 3"
      location="Stockholm" at={{ lat: 59.3, lng: 18.1 }} userCoords={{ latitude: 59.3, longitude: 18.1 }}
      bottom={0} onClose={jest.fn()} onDirections={jest.fn()}
      secondary={{ label: 'Källa', accessibilityLabel: 'Källa', onPress: jest.fn() }} />);
    for (const text of ['Kyrkogården', 'Kvarter 18', 'Parkvägen 3']) {
      expect(screen.getByText(text)).toHaveProp('selectable', true);
    }
  });

  // Hiding the place layer used to hide its card only temporarily. Re-enabling
  // it selected the old feature again and reopened the card without a tap.
  it.each([
    { source: 'mosques', layer: MosqueLayer, toggle: 'Moskéer',
      place: () => first(getMosques(), 'mosque') },
    { source: 'burial-grounds', layer: BurialGroundLayer, toggle: 'Gravkvarter',
      place: () => first(getBurialGrounds(), 'burial ground') },
  ])('dismisses the selected place when the $source layer is hidden and restored', async (poi) => onForegroundMap(async (flushFrame) => {
    await renderSettled(withProviders(<><Bonetider /><Installningar /></>));
    const map = screen.getByTestId('sweden-map');
    await fireEvent(map, 'didFinishRenderingMapFully');
    await fireEvent(map, 'regionDidChange', { nativeEvent: {
      zoom: 12, bounds: [14.7, 56.1, 14.9, 56.3], userInteraction: true,
    } });

    const place = poi.place();
    const glyphs = () => hostsOfType('GeoJSONSource').filter((s) => s.props.id === poi.source);
    const tapPlace = async () => {
      queryGlyphs.mockResolvedValueOnce([{ properties: { id: place.id, sort: poi.source === 'mosques' ? 1 : undefined } }]);
      await fireEvent.press(map, { nativeEvent: { point: [50, 80], lngLat: [place.lng, place.lat] } });
      await flushFrame();
    };
    const directions = `Vägbeskrivning till ${place.name}`;
    const selection = () => ({
      cardVisible: screen.queryByLabelText(directions) !== null,
      ringId: oneOfType(poi.layer, poi.source).props.selectedId,
    });
    const toggleVisibility = () => fireEvent.press(screen.getByRole('switch', { name: poi.toggle }));

    await tapPlace();
    expect(selection()).toEqual({ cardVisible: true, ringId: place.id });
    await toggleVisibility();
    expect(glyphs()).toHaveLength(0);
    expect(screen.queryByLabelText(directions)).toBeNull();
    await toggleVisibility();
    expect(selection()).toEqual({ cardVisible: false, ringId: null });
    await tapPlace();
    expect(selection()).toEqual({ cardVisible: true, ringId: place.id });
  }));

  // THE BUG THIS GUARDS: nothing stopped a fling from parking the camera in the Pacific,
  // where the Skia overlay dutifully projects Sweden's prayer lines over open ocean and
  // the Återställ chip is the only way home.
  //
  // The subtle half is the SIZE of the leash. maxBounds constrains the viewport, so a box
  // shorter than the visible map at minZoom makes MapLibre clamp every frame and the map
  // fights the finger. The two values are one setting in two variables: tightening the
  // bounds without raising minZoom (or lowering minZoom without widening the bounds) is
  // the regression, and it is invisible on a small simulator and obvious on a tall phone.
  it(
    'leashes the camera to a box that still clears the screen at minimum zoom',
    async () => {
      await renderSettled(withProviders(<Bonetider />));
      const camera = first(hostsOfType('Camera'), 'camera');

      const [west, south, east, north] = camera.props.maxBounds as [number, number, number, number];
      const minZoom = camera.props.minZoom as number;

      // Sanity: the leash must contain the framing the reset chip returns to.
      expect(west).toBeLessThan(11.15);
      expect(south).toBeLessThan(55.35);
      expect(east).toBeGreaterThan(23.7);
      expect(north).toBeGreaterThan(69.0);

      // Web Mercator y, as a fraction of the world square — the space maxBounds is
      // actually measured in.
      const mercY = (lat: number) => (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;
      const world = 512 * 2 ** minZoom;
      // Tallest/widest viewport the app ships to (iPhone 16 Pro Max; supportsTablet is
      // false, so nothing larger exists).
      const [widestPt, tallestPt] = [440, 956];

      expect(mercY(south) - mercY(north)).toBeGreaterThan(tallestPt / world);
      expect((east - west) / 360).toBeGreaterThan(widestPt / world);
    },
    MAP_RENDER_TIMEOUT,
  );

  // THE BUG THIS GUARDS: with no GPS fix and no manual city, resolveLocation falls back to
  // Stockholm and labels it "Stockholm (standard)" — but the map strips status qualifiers
  // for the dock, so it rendered a bare, confident "Stockholm" to a user standing in Malmö
  // whose times were ~20 minutes wrong. Nothing on the map admitted the location wasn't
  // theirs; the only hint was a footnote inside Inställningar. The dock must offer to pick
  // a place rather than name one the user never chose.
  it(
    'never names the fallback city as the user location on the map',
    async () => {
      jest
        .mocked(Location.requestForegroundPermissionsAsync)
        .mockResolvedValue({ status: 'denied', granted: false } as never);
      jest
        .mocked(Location.getForegroundPermissionsAsync)
        .mockResolvedValue({ status: 'denied', granted: false } as never);

      await renderSettled(withProviders(<Bonetider />));

      await waitFor(() =>
        expect(screen.getByLabelText('Välj ort. Tiderna gäller Stockholm.')).toBeTruthy(),
      );
      expect(screen.queryByText('Stockholm')).toBeNull();
    },
    MAP_RENDER_TIMEOUT,
  );

  it('renders the Qibla sheet content', async () => {
    await renderSettled(withProviders(<Qibla />));

    expect(screen.getByRole('header', { name: 'Qibla' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Stäng' })).toBeTruthy();
    expect(screen.getByText('från norr')).toBeTruthy();
    expect(screen.getByText(/Mecka ·/)).toBeTruthy();
    // The bearing readout exposes ONE clean spoken label (not the split "148"/"°"/"från
    // norr" visual pieces) so a screen reader announces the qibla as a sentence. Pattern,
    // not a fixed bearing, so it doesn't couple to the test env's default coordinates.
    expect(screen.getByLabelText(/^Qibla \d+ grader från norr$/)).toBeTruthy();
  });

  // ── The live readout ────────────────────────────────────────────────────────────
  // jest.setup's expo-location mock returns a heading subscription that never emits, so
  // every other test sees the screen's static fallback. These install their own emitter,
  // which is the only way to exercise the half of the screen that exists for the moment a
  // reader is actually turning.

  /** The bearing the screen itself will compute — jest.setup fixes the position to
   *  Stockholm. Derived rather than hardcoded so the tests say "40° off" and mean it,
   *  whatever the qibla from Stockholm happens to be. */
  const TEST_QIBLA = qiblaBearing({ latitude: 59.3293, longitude: 18.0686 });

  /** Install a heading emitter for this test, and hand back the function that fires it.
   *  `accuracy` is expo-location's calibration level 0–3; 3 is a trusted reading. */
  function headingEmitter(): (heading: number, accuracy?: number) => Promise<void> {
    type Emit = (h: { trueHeading: number; magHeading: number; accuracy: number }) => void;
    let emit: Emit | null = null;
    jest.mocked(Location.watchHeadingAsync).mockImplementation((async (cb: Emit) => {
      emit = cb;
      return { remove: jest.fn() };
    }) as never);
    return async (heading, accuracy = 3) => {
      await waitFor(() => expect(emit).not.toBeNull());
      await act(async () => {
        emit?.({ trueHeading: heading, magHeading: heading, accuracy });
      });
    };
  }

  it('counts down the turn and names the side to turn toward', async () => {
    const emit = headingEmitter();
    await renderSettled(withProviders(<Qibla />));
    // Facing 40° anticlockwise of the qibla: the short way back is clockwise — your right.
    await emit(TEST_QIBLA - 40);

    expect(screen.queryByText('Vrid åt höger')).toBeNull();
    expect(screen.getByLabelText('Vrid åt höger').props.accessibilityLiveRegion).toBe('polite');
    expect(oneOfType(TurnArc, 'turn arc').props.side).toBe('right');
    expect(allOfType(Icon).some(icon => icon.props.name === 'rotateRight')).toBe(true);
    expect(screen.getByText('40°')).toBeTruthy();
    expect(screen.queryByText('kvar att vrida')).toBeNull();
    // The static bearing gives up the hero slot and keeps a quiet home on the facts line,
    // so it appears exactly once on the screen rather than twice.
    expect(screen.queryByText('från norr')).toBeNull();
    expect(screen.getByText(/Mecka ·.*· qibla \d+°/)).toBeTruthy();
    // ...and the whole instruction reaches a screen reader as one sentence, since the dial
    // that carries it visually is hidden from assistive tech.
    expect(screen.getByLabelText(/^40 grader kvar, vrid åt höger\. Qibla \d+ grader från norr$/)).toBeTruthy();
  });

  it('names the other side when the qibla is anticlockwise of you', async () => {
    const emit = headingEmitter();
    await renderSettled(withProviders(<Qibla />));
    await emit(TEST_QIBLA + 40);

    expect(screen.getByLabelText('Vrid åt vänster')).toBeTruthy();
    expect(oneOfType(TurnArc, 'turn arc').props.side).toBe('left');
    expect(screen.getByText('40°')).toBeTruthy();
  });

  it('offers either turn when facing away from Mecca', async () => {
    const emit = headingEmitter();
    await renderSettled(withProviders(<Qibla />));
    await emit(TEST_QIBLA + 180);
    expect(screen.getByLabelText('Vänd dig om')).toBeTruthy();
    expect(screen.getByText('180°')).toBeTruthy();
    expect(allOfType(TurnArc)).toHaveLength(0);
    expect(allOfType(Icon).map(icon => icon.props.name)).toEqual(expect.arrayContaining(['rotateLeft', 'rotateRight']));
  });

  it('confirms the lock rather than counting, once you are facing Mecca', async () => {
    const emit = headingEmitter();
    await renderSettled(withProviders(<Qibla />));
    await emit(TEST_QIBLA);

    expect(screen.getByLabelText('Du är vänd mot Mecka')).toBeTruthy();
    expect(allOfType(TurnArc)).toHaveLength(0);
    expect(allOfType(Icon).some(icon => icon.props.name === 'checkCircle')).toBe(true);
    expect(screen.getByText('0°')).toBeTruthy();
  });

  it('withholds the count while the compass is still calibrating', async () => {
    const emit = headingEmitter();
    await renderSettled(withProviders(<Qibla />));
    // A reading pointing DEAD at the qibla, but with the calibration level the OS uses to say
    // "don't trust me". The same gate that hides the needle has to hide the number: a count
    // ticking toward a bearing the dial is refusing to draw would be the screen contradicting
    // itself, and would talk a reader into facing the wrong way with full confidence.
    await emit(TEST_QIBLA, 0);

    expect(screen.getByText('Rör telefonen i en åtta')).toBeTruthy();
    expect(allOfType(TurnArc)).toHaveLength(0);
    expect(screen.getByText('från norr')).toBeTruthy();
    // The note says what actually fixes it, not just what to wave.
    expect(screen.getByText(/metall och magnetiska fodral/)).toBeTruthy();
  });

  it('offers the map when the compass cannot be used at all', async () => {
    jest
      .mocked(Location.requestForegroundPermissionsAsync)
      .mockResolvedValueOnce({ status: 'denied', granted: false } as never);
    await renderSettled(withProviders(<Qibla />));

    await waitFor(() => expect(screen.getByText('Kompassen behöver platsåtkomst.')).toBeTruthy());
    // Two ways forward, not a dead end: fix the permission, or read the direction off the
    // map's great-circle arc, which needs no magnetometer at all.
    expect(screen.getByRole('button', { name: /^Öppna/ })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Se qiblalinjen på kartan' }));
    expect(router.dismissTo).toHaveBeenCalledWith('/bonetider');
  });

  it(
    'renders the Inställningar screen once settings load',
    async () => {
      await renderSettled(withProviders(<Installningar />));
      // The header appears after the async settings hydration flips `loaded` (settled above).
      await waitFor(() => expect(screen.getByText('Inställningar')).toBeTruthy());
      const close = screen.getByRole('button', { name: 'Stäng' });
      expect(StyleSheet.flatten(close.props.style)).toMatchObject({ height: 48, width: 48 });
      await fireEvent.press(close);
      expect(router.back).toHaveBeenCalled();
      // The "Förhandsvisning" strip is open — no disclosure to expand. Finding a prayer
      // label with no interaction at all is the claim: the live preview (and thus the
      // calculation module) ran end-to-end inside the screen, and a user sees it without
      // having to discover a fold first.
      expect(screen.getAllByText(/Fajr/).length).toBeGreaterThan(0);
    },
    MAP_RENDER_TIMEOUT,
  );

  it('exposes settings section headings and shows an update notice only after download', async () => {
    await renderSettled(withProviders(<Installningar />));
    for (const name of ['Inställningar', 'Påminnelser', 'Bönetider']) {
      expect(screen.getByRole('header', { name })).toBeTruthy();
    }
    const notice = /En uppdatering är klar/;
    const state = {
      ...Updates.latestContext, isUpdateAvailable: true, isDownloading: true,
      isUpdatePending: false, sequenceNumber: (Updates.latestContext.sequenceNumber ?? 0) + 1,
    };
    try {
      await act(() => Updates.emitTestStateChangeEvent({ context: state }));
      expect(screen.queryByText(notice)).toBeNull();
      await act(() => Updates.emitTestStateChangeEvent({ context: {
        ...state, isDownloading: false, isUpdatePending: true, sequenceNumber: state.sequenceNumber + 1,
      } }));
      expect(screen.getByText(notice)).toBeTruthy();
    } finally {
      Updates.resetLatestContext();
    }
  });

  it('shows the last known city and only offers system settings when GPS is blocked', async () => {
    await AsyncStorage.setItem('lastGpsCoords:v1', JSON.stringify({ latitude: 57.7089, longitude: 11.9746 }));
    jest.mocked(Location.getForegroundPermissionsAsync)
      .mockResolvedValue({ status: 'denied', granted: false, canAskAgain: false } as never);
    await renderSettled(withProviders(<Installningar />));
    expect(screen.getByLabelText('Plats: Göteborg · senast känd. Appen får inte använda din plats.')).toBeTruthy();
    expect(screen.queryByLabelText('Uppdatera plats')).toBeNull();
    expect(screen.getByLabelText(/Öppna .* för plats/)).toBeTruthy();
    expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  });

  it('keeps the GPS denial with the fallback place when permission can be requested again', async () => {
    // Both halves, stated here rather than inherited: the provider READS the permission on
    // mount (getForegroundPermissionsAsync) and only requests it from an explicit gesture.
    // This used to mock the request alone and passed only because the map test above leaks a
    // persistent denial into everything after it — so it was really asserting test order.
    jest
      .mocked(Location.getForegroundPermissionsAsync)
      .mockResolvedValue({ status: 'denied', granted: false } as never);
    jest
      .mocked(Location.requestForegroundPermissionsAsync)
      .mockResolvedValue({ status: 'denied', granted: false } as never);

    await withPlatform('android', async () => {
      await renderSettled(withProviders(<Installningar />));
      await waitFor(() =>
        expect(
          screen.getByLabelText('Plats: Stockholm · standard. Appen får inte använda din plats.'),
        ).toBeTruthy(),
      );
    });
  });

  it('pairs blocked notifications with their platform settings action', async () => {
    await AsyncStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        notifications: { ...DEFAULT_SETTINGS.notifications, enabled: true },
      }),
    );
    jest
      .mocked(Notifications.getPermissionsAsync)
      .mockResolvedValueOnce({ granted: false, canAskAgain: false, status: 'denied' } as never);

    await withPlatform('ios', async () => {
      await renderSettled(withProviders(<Installningar />));
      await waitFor(() =>
        expect(
          screen.getByRole('switch', { name: 'Påminn om bönetider. Notiser är avstängda för islam.se' }),
        ).toBeTruthy(),
      );
      expect(screen.getByRole('button', { name: 'Öppna telefonens inställningar för notiser' })).toBeTruthy();
    });
  });

  it('refreshes notification permission after returning from system settings', async () => {
    await AsyncStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        notifications: { ...DEFAULT_SETTINGS.notifications, enabled: true },
      }),
    );
    const appStateListeners: ((state: AppStateStatus) => void)[] = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      appStateListeners.push(listener);
      return { remove: jest.fn() };
    });
    jest
      .mocked(Notifications.getPermissionsAsync)
      .mockResolvedValueOnce({ granted: false, canAskAgain: false, status: 'denied' } as never)
      .mockResolvedValue({ granted: true, canAskAgain: true, status: 'granted' } as never);

    await renderSettled(withProviders(<Installningar />));
    await waitFor(() => expect(screen.getByLabelText(/avstängda för islam.se/)).toBeTruthy());

    await act(async () => {
      for (const listener of appStateListeners) listener('active');
    });

    await waitFor(() =>
      expect(screen.queryByLabelText(/avstängda för islam.se/)).toBeNull(),
    );
  });

  // Per-alert configuration (lead time + sound, per prayer) moved off Inställningar onto
  // its own screen once it outgrew a section; Inställningar keeps a summary row.
  it('summarises the alerts on Inställningar and pushes the detail screen', async () => {
    await AsyncStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        notifications: { ...DEFAULT_SETTINGS.notifications, enabled: true },
      }),
    );

    await renderSettled(withProviders(<Installningar />));
    const row = await waitFor(() =>
      screen.getByLabelText(/^Tider och ljud: Alla böner · vid bönetid$/),
    );
    await fireEvent.press(row);
    expect(router.navigate).toHaveBeenCalledWith('/(settings)/notiser');
  });

  it('shows the master switch off instead of blaming prayer-time calculation', async () => {
    await renderSettled(withProviders(<Notiser />));

    await waitFor(() =>
      expect(
        screen.getByRole('switch', { name: 'Påminn om bönetider', checked: false }),
      ).toBeTruthy(),
    );
    expect(screen.queryByText(/Ingen bönetid går att räkna ut/)).toBeNull();
  });

  it('keeps the master switch available when reminders are enabled', async () => {
    const notifications = { ...DEFAULT_SETTINGS.notifications, enabled: true };
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, notifications }));
    await renderSettled(withProviders(<Notiser />));
    await fireEvent.press(screen.getByRole('switch', { name: 'Påminn om bönetider', checked: true }));
    expect(screen.getByRole('switch', { name: 'Påminn om bönetider', checked: false })).toBeTruthy();
    await waitFor(async () => {
      const saved = JSON.parse((await AsyncStorage.getItem(SETTINGS_KEY))!);
      expect(saved.notifications).toEqual({ ...notifications, enabled: false });
    });
  });

  it('shows the OS recovery action and the five disabled prayers after a refusal', async () => {
    const permission = jest.mocked(Notifications.getPermissionsAsync);
    const previous = permission.getMockImplementation();
    permission.mockResolvedValue({ granted: false, status: 'denied', canAskAgain: false } as never);
    try {
      await renderSettled(withProviders(<Notiser />));
      expect(await screen.findByText('Notiser är avstängda för islam.se.')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Öppna telefonens inställningar' })).toBeTruthy();
      expect(screen.getAllByRole('switch', { name: /^Påminnelse för/, checked: false, disabled: true })).toHaveLength(5);
      expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    } finally {
      if (previous) permission.mockImplementation(previous);
    }
  });

  // A new phone can bring the settings along without the permission. Its own settings have no
  // switch for an app that has never asked.
  it('asks for the permission when the phone never has', async () => {
    const permission = jest.mocked(Notifications.getPermissionsAsync);
    const previous = permission.getMockImplementation();
    permission.mockResolvedValue({ granted: false, status: 'undetermined', canAskAgain: true } as never);
    const notifications = { ...DEFAULT_SETTINGS.notifications, enabled: true };
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, notifications }));
    try {
      await renderSettled(withProviders(<Notiser />));
      expect(await screen.findByText('Telefonen har inte fått frågan om notiser får visas.')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Öppna telefonens inställningar' })).toBeNull();
      await fireEvent.press(screen.getByRole('button', { name: 'Tillåt notiser' }));
      expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    } finally {
      if (previous) permission.mockImplementation(previous);
    }
  });

  it('says when the reminders could not be set, and tries again', async () => {
    const notifications = { ...DEFAULT_SETTINGS.notifications, enabled: true };
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, notifications }));
    await renderSettled(withProviders(<Notiser />));
    expect(screen.queryByText('Påminnelserna kunde inte ställas in.')).toBeNull();
    await act(async () => { setRemindersFailed(true); });
    expect(screen.getByText('Påminnelserna kunde inte ställas in.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Försök igen' }));
    await waitFor(() => expect(screen.queryByText('Påminnelserna kunde inte ställas in.')).toBeNull());
  });

  it('lets readers configure reminders without enabling delivery first', async () => {
    await renderSettled(withProviders(<Installningar />));
    expect(screen.getByRole('switch', { name: 'Påminn om bönetider', checked: false })).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Tider och ljud: Av'));
    expect(router.navigate).toHaveBeenCalledWith('/(settings)/notiser');
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('explains mixed prayer settings and preserves separate alerts when applying bulk choices', async () => {
    const n = DEFAULT_SETTINGS.notifications;
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({
      ...DEFAULT_SETTINGS,
      notifications: {
        ...n,
        lead: { ...n.lead, fajr: 10, sunrise: 15 },
        sound: { ...n.sound, fajr: 'silent', sunrise: 'silent' },
        lastThirdSound: 'silent',
      },
    }));
    await renderSettled(withProviders(<Notiser />));
    expect(screen.getByLabelText('Tid: Olika per bön')).toBeTruthy();
    expect(screen.getByLabelText('Ljud: Olika per bön')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Tid: Olika per bön'));

    await fireEvent.press(screen.getByRole('radio', { name: /^5\smin innan/ }));
    await fireEvent.press(screen.getByLabelText('Ljud: Olika per bön'));
    await fireEvent.press(screen.getByRole('radio', { name: /^Standardljud/ }));

    await waitFor(async () => {
      const saved = JSON.parse((await AsyncStorage.getItem(SETTINGS_KEY)) ?? '{}');
      for (const key of ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']) {
        expect(saved.notifications.lead[key]).toBe(5);
        expect(saved.notifications.sound[key]).toBe('default');
      }
      expect(saved.notifications.lead.sunrise).toBe(15);
      expect(saved.notifications.sound.sunrise).toBe('silent');
      expect(saved.notifications.lastThirdSound).toBe('silent');
      expect(saved.notifications.enabled).toBe(false);
    });
    expect(screen.queryByText('Olika per bön')).toBeNull();
    expect(screen.getByLabelText('Ljud: Standardljud')).toBeTruthy();
  });

  // The saved settings can be unreadable for a moment at launch. An edit made then is held and
  // replayed over them: carrying the whole record along, it switched the reader's reminders off.
  it('changes only what was touched when the saved settings could not be read at first', async () => {
    const n = DEFAULT_SETTINGS.notifications;
    const own = { ...n, enabled: true, lead: { ...n.lead, maghrib: 15 } };
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, notifications: own }));
    const read = storage.getItem.bind(storage);
    let failing = true;
    const reading = jest.spyOn(storage, 'getItem').mockImplementation(async (key) => {
      if (failing && key === SETTINGS_KEY) throw new Error('disk busy');
      return read(key);
    });
    const warned = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const listeners = new Set<(state: AppStateStatus) => void>();
    const listening = jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
      listeners.add(listener);
      return { remove: () => { listeners.delete(listener); } };
    });
    try {
      await renderSettled(withProviders(<Notiser />));
      await fireEvent.press(screen.getByLabelText('Tid: Vid bönetid'));
      await fireEvent.press(screen.getByRole('radio', { name: /^5\smin innan/ }));
      failing = false;
      await act(async () => { for (const listener of [...listeners]) listener('active'); });
      await waitFor(async () => {
        const saved = JSON.parse((await AsyncStorage.getItem(SETTINGS_KEY))!);
        expect(saved.notifications).toEqual({
          ...own, lead: { ...own.lead, fajr: 5, dhuhr: 5, asr: 5, maghrib: 5, isha: 5 },
        });
      });
    } finally {
      // Not mockRestore: react-native's own stub is a mock too, and would lose its return value.
      listening.mockImplementation(() => ({ remove: jest.fn() }));
      warned.mockRestore();
      reading.mockRestore();
    }
  });

  it('announces Swedish prayer names on the alert detail screen', async () => {
    await AsyncStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        notifications: { ...DEFAULT_SETTINGS.notifications, enabled: true },
      }),
    );

    await renderSettled(withProviders(<Notiser />));
    // WITHOUT OPENING ANYTHING. The Swedish name used to be the description of a toggle
    // buried inside each prayer's collapsed group, so this test had to expand one first —
    // which was the defect, not the setup: the switch a reader wants is the one the
    // collapsed row was reporting on. It now rides on that switch's own spoken label.
    await waitFor(() =>
      expect(
        screen.getByRole('switch', { name: 'Påminnelse för Fajr. Gryningsbönen' }),
      ).toBeTruthy(),
    );
  });

  // THE BUG THIS GUARDS: turning one prayer's reminder off took two taps and a hidden
  // control — expand the group, then find a switch labelled "Påminnelse" inside it. The
  // collapsed row said "Av" and offered no way to change it.
  it('turns one prayer off from the collapsed row, without expanding it', async () => {
    await AsyncStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        notifications: { ...DEFAULT_SETTINGS.notifications, enabled: true },
      }),
    );

    await renderSettled(withProviders(<Notiser />));
    const fajr = await waitFor(() =>
      screen.getByRole('switch', { name: 'Påminnelse för Fajr. Gryningsbönen' }),
    );
    expect(fajr.props.value).toBe(true);

    await fireEvent(fajr, 'valueChange', false);

    await waitFor(async () => {
      const saved = JSON.parse((await AsyncStorage.getItem(SETTINGS_KEY)) ?? '{}');
      expect(saved.notifications.prayers.fajr).toBe(false);
    });
  });

  it('announces an expanded prayer as collapsed when its reminder is switched off', async () => {
    await AsyncStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        notifications: { ...DEFAULT_SETTINGS.notifications, enabled: true },
      }),
    );
    await renderSettled(withProviders(<Notiser />));
    const disclosure = screen.getByRole('button', { name: 'Fajr' });
    await fireEvent.press(disclosure);
    expect(screen.getByRole('button', { name: 'Fajr' }).props.accessibilityState.expanded).toBe(true);

    await fireEvent(
      screen.getByRole('switch', { name: 'Påminnelse för Fajr. Gryningsbönen' }),
      'valueChange',
      false,
    );
    expect(screen.getByRole('button', { name: 'Fajr' }).props.accessibilityState.expanded).toBe(false);
  });

  describe('getting alerts through on Android', () => {
    const exactAlarm = jest.mocked(Notifications.getExactAlarmPermissionsAsync);
    const response = (granted: boolean) =>
      ({ granted, status: granted ? 'granted' : 'denied', canAskAgain: true, expires: 'never' }) as never;
    afterEach(() => {
      exactAlarm.mockResolvedValue(response(true));
    });

    it('offers alarm-clock delivery as an opt-in switch, off until turned on', async () => {
      await withPlatform('android', async () => {
        await renderSettled(withProviders(<Notiser />));
        const alarm = await waitFor(() => screen.getByRole('switch', { name: /^Skicka påminnelser som alarm/ }));
        expect(alarm.props.accessibilityState.checked).toBe(false);
        expect(screen.queryByRole('button', { name: /alarm och påminnelser/ })).toBeNull();

        await fireEvent.press(alarm);
        await waitFor(async () => {
          const saved = JSON.parse((await AsyncStorage.getItem(SETTINGS_KEY)) ?? '{}');
          expect(saved.notifications.alarmClock).toBe(true);
        });
      });
    });

    // Without the exact-alarm permission no alert is exact, so the switch would promise
    // what it cannot do — the way to the permission takes its place.
    it('points to the exact-alarm permission instead when it is denied', async () => {
      exactAlarm.mockResolvedValue(response(false));
      await withPlatform('android', async () => {
        await renderSettled(withProviders(<Notiser />));
        await waitFor(() =>
          expect(
            screen.getByRole('button', { name: 'Öppna Androids inställning för alarm och påminnelser' }),
          ).toBeTruthy(),
        );
        expect(screen.queryByRole('switch', { name: /^Skicka påminnelser som alarm/ })).toBeNull();
        expect(screen.getByText(/Utan tillåtelse för alarm/)).toBeTruthy();
      });
    });

    it('shows neither on iOS, which has no such settings', async () => {
      await withPlatform('ios', async () => {
        await renderSettled(withProviders(<Notiser />));
        expect(screen.queryByRole('switch', { name: /^Skicka påminnelser som alarm/ })).toBeNull();
        expect(screen.queryByRole('button', { name: /alarm och påminnelser/ })).toBeNull();
      });
    });
  });

  it('keeps the chosen city when GPS fails and switches only on a successful retry', async () => {
    const manualLocation = { name: 'Umeå', latitude: 63.8258, longitude: 20.263 };
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({
      ...DEFAULT_SETTINGS, locationMode: 'manual', manualLocation,
    }));
    jest.mocked(Location.getCurrentPositionAsync).mockRejectedValueOnce(new Error('unavailable'));
    await renderSettled(withProviders(<BytPlats />));
    expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('Använd min plats'));
    expect(await screen.findByText(/Det gick inte att hämta din plats/)).toBeTruthy();
    expect(router.dismissTo).not.toHaveBeenCalled();
    const read = async () => JSON.parse((await AsyncStorage.getItem(SETTINGS_KEY))!);
    expect(await read()).toMatchObject({ locationMode: 'manual', manualLocation });
    await fireEvent.press(screen.getByLabelText('Använd min plats'));
    await waitFor(async () => expect(await read()).toMatchObject({ locationMode: 'gps' }));
    expect(router.dismissTo).toHaveBeenCalledTimes(1);
  });

  it('searches the city picker diacritic-insensitively', async () => {
    await renderSettled(withProviders(<BytPlats />));

    await fireEvent.changeText(screen.getByLabelText('Sök ort eller län'), 'umea');

    expect(screen.getByText('1 träff')).toBeTruthy();
    expect(screen.getByText('Umeå')).toBeTruthy();
    expect(screen.queryByText('Stockholm')).toBeNull();
  });

  it('shows Stockholm as selected when manual mode is using its default city', async () => {
    await AsyncStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ ...DEFAULT_SETTINGS, locationMode: 'manual', manualLocation: null }),
    );

    await renderSettled(withProviders(<BytPlats />));

    expect(screen.getByRole('button', { name: /^Stockholm,/ }).props.accessibilityState).toEqual({
      selected: true,
    });
  });

  it('persists the selected city and returns once on a rapid triple tap', async () => {
    jest.clearAllMocks();
    await renderSettled(withProviders(<BytPlats />));

    await fireEvent.changeText(screen.getByLabelText('Sök ort eller län'), 'umea');
    const city = screen.getByRole('button', { name: /^Umeå,/ });
    await act(async () => {
      await fireEvent.press(city);
      await fireEvent.press(city);
      await fireEvent.press(city);
    });

    await waitFor(async () => {
      const raw = await AsyncStorage.getItem(SETTINGS_KEY);
      expect(raw).not.toBeNull();
      const saved = JSON.parse(raw ?? '{}') as typeof DEFAULT_SETTINGS;
      expect(saved.locationMode).toBe('manual');
      expect(saved.manualLocation?.name).toBe('Umeå');
    });
    expect(router.dismissTo).toHaveBeenCalledTimes(1);
    expect(router.dismissTo).toHaveBeenCalledWith('/(settings)/installningar');
  });

  // The qibla arc's switch, now in the "Karta" section and reachable with no disclosure
  // to open first. What matters is that the control reaches persistence: the map reads
  // settings.showQibla straight off the store, so a toggle that renders but writes
  // nothing would look completely correct on screen while the arc never moved.
  it('persists the qibla-arc switch from Karta', async () => {
    await renderSettled(withProviders(<Installningar />));
    await waitFor(() => expect(screen.getByText('Inställningar')).toBeTruthy());

    // On by default — the arc is a feature, not an opt-in.
    const toggle = screen.getByRole('switch', { name: /Qiblalinje/ });
    expect(toggle.props.accessibilityState.checked).toBe(true);

    await fireEvent.press(toggle);

    await waitFor(async () => {
      const saved = JSON.parse((await AsyncStorage.getItem(SETTINGS_KEY)) ?? '{}');
      expect(saved.showQibla).toBe(false);
    });
  });

  // The night times are the opposite default: OFF, because they are not prayer times and a
  // reader who has not asked for them must not find them in a list of obligations. Same
  // reach-persistence claim as the qibla switch — the dock reads settings.showNightTimes
  // straight off the store, so a toggle that renders but writes nothing would look right
  // and change nothing.
  it('persists the night-times switch from Förhandsvisning, and it starts off', async () => {
    await renderSettled(withProviders(<Installningar />));
    await waitFor(() => expect(screen.getByText('Inställningar')).toBeTruthy());

    const toggle = screen.getByRole('switch', { name: /Nattens tider/ });
    expect(toggle.props.accessibilityState.checked).toBe(false);

    await fireEvent.press(toggle);

    await waitFor(async () => {
      const saved = JSON.parse((await AsyncStorage.getItem(SETTINGS_KEY)) ?? '{}');
      expect(saved.showNightTimes).toBe(true);
    });
  });

  // THE BUG THIS GUARDS: these four switches used to sit inside a collapsed "Utseende"
  // group, so the only thing announcing them was that header's summary line — and when a
  // toggle was added to the card but not to the summary, it became unreachable by
  // recognition entirely. Recognition over recall means the control itself is on the
  // screen, not a promise that it exists behind a fold. If a future change hides any of
  // these again, this fails.
  it('shows every display switch without opening anything first', async () => {
    await renderSettled(withProviders(<Installningar />));
    await waitFor(() => expect(screen.getByText('Inställningar')).toBeTruthy());

    expect(screen.getByRole('switch', { name: /Moskéer/ })).toBeTruthy();
    expect(screen.getByRole('switch', { name: /Qiblalinje/ })).toBeTruthy();
    expect(screen.getByRole('switch', { name: /Nattens tider/ })).toBeTruthy();
    expect(screen.getByRole('switch', { name: /Haptik/ })).toBeTruthy();
    // The theme picker and the Hijri stepper likewise — both were behind the same fold.
    // All three now share one "Appen" card rather than a titled section each; the pin is
    // that they are on screen, not which heading they sit under. The stepper is
    // "Hijri-dagar" since that merge: its section title used to supply the "Hijri", and a
    // row called "Dagar" among a theme picker and a haptics switch names nothing.
    expect(screen.getByRole('radio', { name: /Automatiskt/ })).toBeTruthy();
    expect(screen.getByLabelText(/^Hijri-datum/)).toBeTruthy();
  });

  it('updates the Hijri date with the day offset in the same adjustable control', async () => {
    await withPlatform('android', async () => {
      await renderSettled(withProviders(<Installningar />));
      const readValue = () =>
        screen.getByRole('adjustable', { name: 'Hijri-datum' }).props.accessibilityValue.text;
      const before = readValue();
      expect(before).toMatch(/^0\sdagar, .+/);
      await fireEvent.press(screen.getByLabelText('Öka Hijri-datum'));
      await waitFor(() => expect(readValue()).toMatch(/^[+]1\sdag, .+/));
      expect(readValue().split(', ')[1]).not.toBe(before.split(', ')[1]);
    });
  });

  // THE RULE THIS GUARDS: no line of copy on a screen may say what another line on that
  // screen already says. These four were the surviving violations, and each was removed
  // for a stated reason — restoring any of them is a regression, not a clarification.
  it('says each thing once on Inställningar', async () => {
    await renderSettled(withProviders(<Installningar />));
    await waitFor(() => expect(screen.getByText('Inställningar')).toBeTruthy());

    // A Toggle is ONE accessibility node, so its label and description are its accessible
    // NAME — that is what to assert on, not loose text.
    //
    // The two place layers carried the same sentence with one noun swapped, each naming
    // the switch above it. Both descriptions are gone: the names are now bare.
    expect(screen.getByRole('switch', { name: 'Moskéer' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Gravkvarter' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Nattens tider' })).toBeTruthy();
    expect(screen.getByText('Appen')).toBeTruthy();
    for (const gone of ['Utseende', 'Förhandsvisning', 'Hijri-kalender']) {
      expect(screen.queryByText(gone)).toBeNull();
    }
  });

  it('says each thing once on Påminnelser', async () => {
    await AsyncStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        notifications: { ...DEFAULT_SETTINGS.notifications, enabled: true },
      }),
    );
    await renderSettled(withProviders(<Notiser />));
    await waitFor(() => expect(screen.getByText('Påminnelser')).toBeTruthy());

    // First clause restated the section's own title, second restated the heading below it.
    expect(
      screen.queryByText('Ändrar alla böner på en gång. Du kan finjustera varje bön nedan.'),
    ).toBeNull();

    // The end of Fajr spent five strings on one boolean, three of them saying that sunrise
    // ends Fajr. The two non-prayer alerts now share one section and one footnote.
    expect(screen.queryByText('Påminn vid Shurūq')).toBeNull();
    expect(screen.queryByText('Soluppgång – slutet på Fajr-tiden')).toBeNull();
    expect(screen.queryByText('Påminn när sista tredjedelen börjar')).toBeNull();
    expect(screen.queryByText('Notisen kommer exakt när tiden går in.')).toBeNull();
    expect(screen.getByText('Övriga påminnelser')).toBeTruthy();
  });

  // THE BUG THIS GUARDS: Beräkning is where a user changes the method, the madhab, the
  // high-latitude rule and six per-prayer offsets — and it used to show no times at all,
  // so every tap moved a checkmark and nothing else. The introduction of the time had
  // already fixed exactly this for its own method step ("a setting you can watch land
  // is a setting you can judge") and the lesson never crossed over. The pinned
  // PreviewStrip is that fix; this asserts the loop is actually closed, by picking the
  // one option whose consequence is unambiguous — Hanafi computes a LATER ʿAṣr.
  it('moves a visible time when Beräkning changes the madhab', async () => {
    await renderSettled(withProviders(<Berakning />));

    const asrBefore = screen.getByTestId('preview-time-asr').props.children as string;
    expect(asrBefore).toMatch(/^\d{2}:\d{2}$/);

    await fireEvent.press(screen.getByLabelText(/^ʿAṣr:/));
    await fireEvent.press(screen.getByRole('radio', { name: /^Hanafi/ }));

    await waitFor(() => {
      const asrAfter = screen.getByTestId('preview-time-asr').props.children as string;
      expect(asrAfter).not.toBe(asrBefore);
      expect(asrAfter > asrBefore).toBe(true); // "16:29" > "15:42" lexicographically for HH:mm
    });
  });

  it('compares against the original calculation and clears the feedback after four seconds', async () => {
    jest.useFakeTimers({ now: PINNED_QUIET });
    try {
      await renderSettled(withProviders(<Berakning />));
      const change = () => screen.queryByLabelText(/ʿAṣr .*minuter senare/);
      await fireEvent.press(screen.getByLabelText(/^ʿAṣr:/));
      await fireEvent.press(screen.getByRole('radio', { name: /^Hanafi/ }));
      expect(change()).toBeTruthy();
      await fireEvent.press(screen.getByLabelText(/^ʿAṣr:/));
      await fireEvent.press(screen.getByRole('radio', { name: /^Shafi/ }));
      expect(change()).toBeNull();
      await fireEvent.press(screen.getByLabelText(/^ʿAṣr:/));
      await fireEvent.press(screen.getByRole('radio', { name: /^Hanafi/ }));
      await act(() => { jest.advanceTimersByTime(3999); });
      expect(change()).toBeTruthy();
      await act(() => { jest.advanceTimersByTime(1); });
      expect(change()).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  // Avrundning followed the other adhan CalculationParameters to Beräkning — it shapes a
  // computed time (and rounding Maghrib the wrong way moves when a fast ends), so it
  // never belonged among theme and map toggles.
  it('offers Avrundning on Beräkning, not on Inställningar', async () => {
    await renderSettled(withProviders(<Berakning />));
    expect(screen.getByLabelText(/Avrundning: Närmaste minut/)).toBeTruthy();

    await screen.unmount();
    await renderSettled(withProviders(<Installningar />));
    await waitFor(() => expect(screen.getByText('Inställningar')).toBeTruthy());
    expect(screen.queryByLabelText(/^Avrundning:/)).toBeNull();
  });

  it('renders the Om screen as an identity page (masthead + integritet + fine-print credits)', async () => {
    // Om is the calm identity page: a masthead (wordmark + one-line lead), a privacy
    // promise, support links, and an imprint colophon with the version + the map
    // attribution as fine print. The old technical "Bygger på" dependency card is GONE
    // (no real user recognises adhan / MapLibre / MapTiler) — this guard keeps it gone,
    // along with the FAQ (which lives on /vanliga-fragor) and Kontakt.
    await render(<Om />);
    expect(screen.getByText('islam.se')).toBeTruthy(); // masthead wordmark
    expect(screen.getByText(/En karta över Sveriges bönetider/)).toBeTruthy();
    expect(screen.getByText(/Bönetider och qibla räknas ut på din telefon/)).toBeTruthy();
    expect(screen.getByText(/Version /)).toBeTruthy();
    // The required map attribution is present, but as fine print — not a prominent card.
    expect(screen.getByText(/Kartdata/)).toBeTruthy();
    expect(screen.queryByText('Bygger på')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mejla oss' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Hur räknas bönetiderna ut?' })).toBeNull();
  });

  // Progressive disclosure on the FAQ screen: each answer stays folded behind
  // its question until the reader taps it. Guards the FaqItem accordion
  // wiring (a11y + toggle).
  it('keeps a FAQ answer collapsed until its question is pressed', async () => {
    await render(<VanligaFragor />);
    const question = screen.getByRole('button', { name: 'Hur räknas bönetiderna ut?' });
    expect(question.props.accessibilityState.expanded).toBe(false);

    await fireEvent.press(question);
    expect(
      screen.getByRole('button', { name: 'Hur räknas bönetiderna ut?' }).props.accessibilityState
        .expanded,
    ).toBe(true);
  });

  // Kontakt is wired directly to the native mail composer from Inställningar —
  // no intermediate Kontakt screen. Opening a screen with a single mail row
  // was friction without payoff. Tapping the row fires the composer.
  it('Inställningar Kontakt-row fires the native mail composer directly', async () => {
    jest.clearAllMocks();
    await renderSettled(withProviders(<Installningar />));
    await waitFor(() => expect(screen.getByText('Inställningar')).toBeTruthy());

    await fireEvent.press(screen.getByRole('button', { name: 'Mejla oss' }));
    await waitFor(() =>
      expect(MailComposer.composeAsync).toHaveBeenCalledWith({ recipients: ['support@islam.se'] }),
    );
  });

  it('offers independent, optional reporting controls under Integritet', async () => {
    await render(<Om />);
    const usage = () => screen.getByRole('switch', { name: /^Dela användningsstatistik/ });
    const diagnostics = () => screen.getByRole('switch', { name: /^Dela felrapporter/ });
    expect(usage().props.accessibilityState.checked).toBe(false);
    expect(diagnostics().props.accessibilityState.checked).toBe(false);
    await fireEvent.press(usage());
    expect(usage().props.accessibilityState.checked).toBe(true);
    expect(diagnostics().props.accessibilityState.checked).toBe(false);
    await fireEvent.press(usage());
    expect(usage().props.accessibilityState.checked).toBe(false);
  });

  it('links the privacy policy from Om appen', async () => {
    await render(<Om />);
    await fireEvent.press(screen.getByRole('link', { name: 'Integritetspolicy' }));
    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith('https://islam.se/integritetspolicy/');
  });

  it.each([
    ['ios', 'https://apps.apple.com/app/id6774383118?action=write-review'],
    ['android', 'https://play.google.com/store/apps/details?id=se.islam.mobile'],
  ] as const)('opens the %s rating link directly', async (os, url) => withPlatform(os, async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    try {
      await render(<Om />);
      await fireEvent.press(screen.getByRole('link', { name: 'Betygsätt appen' }));
      expect(open).toHaveBeenCalledWith(url);
    } finally { open.mockRestore(); }
  }));

  // The map attribution links each provider, even though it now sits as quiet fine print
  // rather than a prominent "Bygger på" card. Guards the inline adhan credit (the
  // prayer-time engine, the one a curious reader is most likely to follow).
  it('links the adhan library from the credits', async () => {
    jest.clearAllMocks();
    await render(<Om />);
    await fireEvent.press(screen.getByRole('link', { name: 'adhan' }));
    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith('https://github.com/batoulapps/adhan-js');
  });
});

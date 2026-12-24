// What may lie over the map, and what must take it away again.
//
// The map has several things to put on top of itself: a place's card, a line's explanation,
// a permission card, a looked-up town, the widget guide, the open schedule. Each is simple
// alone. The bugs lived between them: a card in front of the schedule, an explanation under
// a card, last night's preview in the morning.
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { Map as NativeMap } from '@maplibre/maplibre-react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { useEffect } from 'react';
import { AccessibilityInfo, AppState, type AppStateStatus, Linking } from 'react-native';

import Bonetider from '@/app/bonetider';
import { PlaceCard } from '@/components/map/PlaceCard';
import { PrayerDock } from '@/components/map/PrayerDock';
import { SolarSkiaOverlay } from '@/components/map/skia/SolarSkiaOverlay';
import { MapNav } from '@/components/nav/MapNav';
import { IntroProvider } from '@/lib/intro-context';
import { LocationProvider } from '@/lib/location/context';
import { resetLocationLaunchCountForTests } from '@/lib/location-hint';
import { project } from '@/lib/map/projection';
import { getMosques } from '@/lib/mosques';
import { greatCirclePoints, KAABA } from '@/lib/qibla';
import { SettingsProvider, useSettings } from '@/lib/settings/context';
import type { PrayerSettings } from '@/lib/settings/types';
import { first } from '@/test-utils/at';
import { allOfType, oneOfType } from '@/test-utils/rendered';

jest.setTimeout(60_000);

// 20 May 2026, 13:00 in Stockholm. Only `Date` is faked unless a test asks for more.
const NOON = Date.UTC(2026, 4, 20, 11);
const REAL_TIMERS = [
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'nextTick',
  'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback',
  'performance', 'hrtime',
] as const;
const at = (now: number) => jest.useFakeTimers({ now, doNotFake: [...REAL_TIMERS] });

const queryGlyphs = (NativeMap as unknown as { queryRenderedFeatures: jest.Mock<() => Promise<object[]>> }).queryRenderedFeatures;
const permission = (status: string) => ({ status, granted: status === 'granted', canAskAgain: status !== 'denied', expires: 'never' }) as never;

const APP_STATE = Object.getOwnPropertyDescriptor(AppState, 'currentState')!;
const appListeners = new Set<(state: AppStateStatus) => void>();
let frames: ((time: number) => void)[] = [];
let update: ReturnType<typeof useSettings>['update'];

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  resetLocationLaunchCountForTests();
  Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' });
  appListeners.clear();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    const hear = listener as (state: AppStateStatus) => void;
    appListeners.add(hear);
    return { remove: () => { appListeners.delete(hear); } };
  });
  frames = [];
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((frame) => frames.push(frame));
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  Object.defineProperty(AppState, 'currentState', APP_STATE);
});

async function app(state: AppStateStatus) {
  Object.defineProperty(AppState, 'currentState', { configurable: true, value: state });
  await act(async () => { for (const hear of [...appListeners]) hear(state); });
}
const nextFrame = () => act(async () => { for (const frame of frames.splice(0)) frame(0); });

function Settings() {
  const settings = useSettings();
  useEffect(() => { update = settings.update; });
  return null;
}
const map = () => screen.getByTestId('sweden-map');
async function settle(zoom: number, bounds: number[]) {
  await fireEvent(map(), 'regionDidChange', { nativeEvent: { zoom, bounds, userInteraction: false } });
}
async function open({ firstRun = false } = {}) {
  await render(
    <SettingsProvider>
      <Settings />
      {firstRun
        ? <IntroProvider><LocationProvider><Bonetider /></LocationProvider></IntroProvider>
        : <LocationProvider><Bonetider /></LocationProvider>}
    </SettingsProvider>,
  );
  await act(async () => {});
  await settle(4.5, [11.15, 55.35, 23.7, 69.0]);
  await fireEvent(map(), 'didFinishRenderingMapFully');
}

const dock = () => oneOfType(PrayerDock, 'dock').props;
const cards = () => allOfType(PlaceCard).length;
const explanation = () => screen.queryByText(/Linjen visar qibla/);

async function tapMosque() {
  await settle(12, [17, 59, 19, 60]);
  const mosque = first(getMosques(), 'mosque');
  queryGlyphs.mockResolvedValueOnce([{ properties: { id: mosque.id, sort: 1 } }]);
  await fireEvent.press(map(), { nativeEvent: { point: [90, 120], lngLat: [mosque.lng, mosque.lat] } });
  await nextFrame();
}
async function tapQiblaArc() {
  const { userPoint, camera } = oneOfType(SolarSkiaOverlay, 'overlay').props;
  const arc = greatCirclePoints({ longitude: userPoint[0], latitude: userPoint[1] }, KAABA, 96)[5]!;
  const { x, y } = project(arc[0], arc[1], camera.value);
  await fireEvent.press(map(), { nativeEvent: { point: [x, y], lngLat: arc } });
  await nextFrame();
}
const toggleDock = () => fireEvent(screen.getByTestId('prayer-dock-toggle'), 'accessibilityTap');

it('puts a place card away when the schedule opens over it', async () => {
  await open();
  await tapMosque();
  expect(cards()).toBe(1);

  await toggleDock();

  expect(screen.getByLabelText('Dölj bönetider')).toBeTruthy();
  expect(cards()).toBe(0);
});

it('puts a place card away for good when its layer is hidden', async () => {
  await open();
  await tapMosque();

  await act(async () => { update({ showMosques: false }); });
  expect(cards()).toBe(0);
  await act(async () => { update({ showMosques: true }); });
  expect(cards()).toBe(0);
});

// The arc and the pins are not drawn then, so a tap must not explain or open them.
it('opens nothing from the map during the first run', async () => {
  at(NOON);
  jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValue(permission('undetermined'));
  await open({ firstRun: true });
  expect(screen.getByTestId('first-run-surface')).toBeTruthy();

  await tapQiblaArc();
  expect(explanation()).toBeNull();

  await tapMosque();
  expect(cards()).toBe(0);
  queryGlyphs.mockReset();
  queryGlyphs.mockResolvedValue([]);
});

it.each([
  ['the next morning', Date.UTC(2026, 4, 21, 3), true],
  ['after midnight, minutes later', Date.UTC(2026, 4, 20, 22, 1), true],
  ['an hour later', NOON + 60 * 60_000, true],
  ['five minutes later', NOON + 5 * 60_000, false],
])('comes back %s', async (_when, back, live) => {
  const left = back - NOON > 60 * 60_000 && back < Date.UTC(2026, 4, 21) ? back - 4 * 60_000 : NOON;
  at(left);
  await open();
  await act(async () => { dock().clock.stepDay(1); });
  expect(dock().clock.dayOffset).toBe(1);

  await app('background');
  jest.setSystemTime(back);
  await app('active');

  expect(dock().clock.mode).toBe(live ? 'live' : 'scrub');
  if (live) {
    expect(dock().clock.dayOffset).toBe(0);
    expect(dock().clock.now).toBe(back);
  } else expect(dock().clock.dayOffset).toBe(1);
});

it('closes the widget guide when the new widget is what opened the app', async () => {
  let openUrl: ((event: { url: string }) => void) | undefined;
  jest.spyOn(Linking, 'addEventListener').mockImplementation((_event, listener) => {
    openUrl = listener;
    return { remove() {} };
  });
  await open();
  await act(async () => { dock().onWidget(Date.now()); });
  expect(screen.getByText(/Bönetider på/)).toBeTruthy();

  await act(async () => { openUrl!({ url: 'islamse:///countdown/prayer-times' }); });

  expect(screen.queryByText(/Bönetider på/)).toBeNull();
});

it('opens Väder on the hour its disc was drawn for', async () => {
  at(NOON);
  await open();
  const params = () => oneOfType(MapNav, 'nav').props.weatherHref.params;
  expect(params().at).toBeUndefined();

  await act(async () => { dock().clock.setFraction(0.875); });

  expect(params().at).toBe(String(dock().clock.now));
});

it('tells a screen reader that the map is missing and the times are not', async () => {
  const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockImplementation(() => undefined);
  await open();
  await fireEvent(map(), 'didFailLoadingMap');

  const notice = 'Kartan kunde inte laddas. Bönetiderna stämmer ändå.';
  expect(screen.getByText(notice).props.accessibilityLiveRegion).toBe('polite');
  expect(say).toHaveBeenCalledWith(notice, { queue: true });
});

// ── The permission card ──────────────────────────────────────────────────────────────────

const locationCard = () => screen.queryByText('Visa tider för din plats');
async function openWithLocationCard() {
  jest.useFakeTimers({ now: NOON });
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((frame) => frames.push(frame));
  jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValue(permission('undetermined'));
  await open();
}
async function wait(ms: number) {
  await act(async () => { jest.advanceTimersByTime(ms); });
  await act(async () => {});
}

it('explains no line under the permission card', async () => {
  await openWithLocationCard();
  await wait(1100);
  expect(locationCard()).toBeTruthy();

  await tapQiblaArc();
  expect(explanation()).toBeNull();

  await fireEvent.press(screen.getByLabelText('Stäng'));
  await tapQiblaArc();
  expect(explanation()).toBeTruthy();
});

it('takes the position card down when a town is chosen somewhere else', async () => {
  await openWithLocationCard();
  await wait(1100);
  expect(locationCard()).toBeTruthy();

  const manual: Partial<PrayerSettings> = {
    locationMode: 'manual', manualLocation: { name: 'Lund', latitude: 55.7058, longitude: 13.191 },
  };
  await act(async () => { update(manual); });

  expect(locationCard()).toBeNull();
});

it('spends no showing on a card a held place would cover', async () => {
  await openWithLocationCard();
  await fireEvent(map(), 'touchStart', { nativeEvent: { touches: [{}], pageX: 100, pageY: 200 } });
  await fireEvent(map(), 'longPress', { nativeEvent: { point: [100, 200], lngLat: [18, 59] } });
  expect(dock().previewingPlace).toBe(true);

  await wait(1100);

  expect(locationCard()).toBeNull();
  expect(await AsyncStorage.getItem('locationHintSeen:v1')).toBeNull();
});

// The reveal cover, on the landing it was written for: a fresh install, the very first time
// the map is ever drawn, with the first run's sheet over it.
//
// THE BUG: MapLibre fills its own surface with a pale grey until the first tiles composite,
// so that landing arrived as a near-white flash across a dark screen, seconds long on a cold
// cache. There is no prop for that fill (v11's Map takes no load colour, and
// androidView="texture" makes no difference: it belongs to the renderer, not the surface), so
// the screen covers the basemap itself until it has really drawn.
//
// The cover is asserted by TESTID rather than by colour: what must hold is that the basemap
// is hidden exactly between mount and first paint. Which colour hides it is nordicStyle's
// business, and basemapGroundFor is what keeps it honest.
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import Bonetider from '@/app/bonetider';
import { IntroProvider } from '@/lib/intro-context';
import { LocationProvider } from '@/lib/location/context';
import { SettingsProvider } from '@/lib/settings/context';

// bonetider.tsx's own safety net for the cover. Duplicated rather than imported: this asserts
// that a net EXISTS, not its value.
const MAP_REVEAL_TIMEOUT_MS = 8000;

jest.setTimeout(20_000);

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

async function launch(): Promise<void> {
  await render(<SettingsProvider><IntroProvider><LocationProvider>
    <Bonetider />
  </LocationProvider></IntroProvider></SettingsProvider>);
  await act(async () => {});
  await act(async () => {
    await fireEvent(screen.getByTestId('sweden-map'), 'regionDidChange', {
      nativeEvent: { zoom: 4.5, bounds: [11.15, 55.35, 23.7, 69.0] },
    });
  });
  // The first run is what is in front of the map on this landing.
  expect(screen.getByRole('header', { name: 'Välj ort' })).toBeTruthy();
}

const cover = () => screen.queryByTestId('map-reveal-cover');

it('covers the basemap from the first frame, and uncovers it only once it has drawn', async () => {
  await launch();

  // Present before the map says anything at all: the flash happened in the very first
  // frames, so a cover that waited for an event would arrive after it.
  expect(cover()).toBeTruthy();

  await act(async () => {
    await fireEvent(screen.getByTestId('sweden-map'), 'didFinishRenderingMapFully');
  });

  expect(cover()).toBeNull();
});

it('gives up on a map that never finishes, rather than covering it forever', async () => {
  await launch();
  expect(cover()).toBeTruthy();

  // `…MapFully` means every tile in view arrived, which offline never does. Without this
  // net the cover would be permanent and the map simply unreachable — a far worse failure
  // than the flash it exists to hide.
  await act(async () => { jest.advanceTimersByTime(MAP_REVEAL_TIMEOUT_MS); });
  await act(async () => {});

  expect(cover()).toBeNull();
});

it('uncovers a map that failed outright, so the notice about it can be read', async () => {
  await launch();
  expect(cover()).toBeTruthy();

  await act(async () => {
    await fireEvent(screen.getByTestId('sweden-map'), 'didFailLoadingMap');
  });

  // A map that has given up should be shown as the flat ground it is going to stay, with its
  // notice on top — not as a screen still pretending to load.
  expect(cover()).toBeNull();
  expect(screen.getByText('Kartan kunde inte laddas. Bönetiderna stämmer ändå.')).toBeTruthy();
});

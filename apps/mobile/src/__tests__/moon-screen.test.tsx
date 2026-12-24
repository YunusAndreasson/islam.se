// Månen, mounted. The screen is a lot of ephemeris feeding a little copy, and the failures
// worth catching are the ones where a real fact reaches the reader as a wrong sentence — so
// the clock is pinned and the assertions are about what the screen SAYS.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useKeepAwake } from 'expo-keep-awake';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useEffect, type ReactElement, type ReactNode } from 'react';
import { AccessibilityInfo, BackHandler, useWindowDimensions } from 'react-native';

import { TurnArc, TurnReadout } from '@/components/ui/TurnGuide';
import { allOfType, oneOfType } from '@/test-utils/rendered';
import Manen from '@/app/manen';
import { hapticSuccess } from '@/lib/haptics';
import { IntroProvider } from '@/lib/intro-context';
import { LocationProvider } from '@/lib/location/context';
import { moonSky } from '@/lib/moon/ephemeris';
import { SettingsProvider } from '@/lib/settings/context';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(),
}));

// The sighting fires ONE confirming tap, and the policy in lib/haptics is the reason it may
// (class 1, an outcome reached). Asserted at the cue rather than at the native call: under
// jest-expo, which runs as iOS, an assertion on performAndroidHapticsAsync passes silently
// whatever the app does. See the repo's "Jest Mock Stability" note.
jest.mock('@/lib/haptics', () => ({
  hapticSelection: jest.fn(),
  hapticSuccess: jest.fn(),
  hapticLight: jest.fn(),
  hapticWarning: jest.fn(),
  setHapticsEnabled: jest.fn(),
}));

// Only `Date` is faked; every timer API stays real so React Testing Library's async helpers
// still work. Same recipe, and same reason, as day-navigation.test.tsx.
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

// 18 February 2026, mid-afternoon in Stockholm. Chosen, not arbitrary: the conjunction was
// at 12:01 UTC the day before, so this is a crescent a little over a day old — the one
// evening in the month when every part of this screen has something real to say. The
// position comes from jest.setup's location mock (Stockholm).
const PINNED_NOW = Date.UTC(2026, 1, 18, 14, 0, 0);

/** Stockholm — the position jest.setup's location mock hands out. */
const HERE = { latitude: 59.3293, longitude: 18.0686 };
/** Where the Moon actually stands at the pinned instant. Derived rather than hardcoded, so a
 *  test that says "40° off the Moon" means it whatever the ephemeris returns — the same trick
 *  screens.test.tsx plays with TEST_QIBLA. */
const MOON = moonSky(HERE, new Date(PINNED_NOW));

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

function withProviders(node: ReactNode) {
  return (
    <SettingsProvider>
      <IntroProvider>
        <LocationProvider>{node}</LocationProvider>
      </IntroProvider>
    </SettingsProvider>
  );
}

/** Render and let the providers hydrate from storage before asserting. */
async function renderSettled(node: ReactElement): Promise<void> {
  await render(node);
  await act(async () => {
    await Promise.resolve();
  });
}

describe('Månen', () => {
  beforeEach(async () => {
    // Exercise the native segmented control here; compact radio choices have
    // their own checked-state coverage in SegmentedChoice.test.tsx.
    jest.mocked(useWindowDimensions).mockReturnValue({ width: 411, height: 914, scale: 2.625, fontScale: 1 });
    jest.useFakeTimers({ now: PINNED_NOW, doNotFake: [...REAL_TIMER_APIS] });
    await AsyncStorage.clear();
    jest.clearAllMocks();
    jest.mocked(Location.watchHeadingAsync).mockReset();
    jest
      .mocked(Location.watchHeadingAsync)
      .mockImplementation((async () => ({ remove: jest.fn() })) as never);
    jest.mocked(Location.requestForegroundPermissionsAsync).mockReset();
    jest
      .mocked(Location.requestForegroundPermissionsAsync)
      .mockImplementation((async () => ({ status: 'granted', granted: true })) as never);
  });

  // Every sibling that fakes the clock pairs it with this. Without it `Date` stays pinned to
  // PINNED_NOW for whatever runs next in the worker, and any module-level cache warmed under
  // the fake clock is never invalidated — the setup/teardown leak the repo's own
  // "Jest Mock Stability" note was written about.
  afterEach(() => {
    jest.useRealTimers();
  });

  it('leads the switch with the mode it opens in', async () => {
    // The order and the default are one decision, and TypeScript now holds them together
    // (`INITIAL_MODE = MODES[0].value`). This asserts the half the compiler cannot: that the
    // segment the reader lands on is the one their eye reaches first. A screen opening on the
    // SECOND of two segments spends its first impression saying "you are not on the main one".
    await renderSettled(withProviders(<Manen />));

    const [first, second] = screen.getAllByRole('radio');
    expect(first).toHaveTextContent('På himlen');
    expect(second).toHaveTextContent('Månaden');
    // ...and it is the one actually selected, so the order is not merely cosmetic.
    expect(screen.getByRole('radio', { selected: true })).toHaveTextContent('På himlen');
  });

  it('opens on the sky, and keeps the date there', async () => {
    // THE LANDING MODE IS PART OF THE ARGUMENT, not a default nobody chose. The month is
    // reckoned FROM the sky, and this screen's own copy tells the reader the arithmetic is no
    // part of the ruling — so opening on the calculated ring, with the observation one tap
    // behind it, had those two the wrong way round. A regression to 'month' would read as a
    // cosmetic difference and would quietly undo that.
    await renderSettled(withProviders(<Manen />));

    expect(screen.getByText('Månen')).toBeTruthy();
    expect(screen.getByLabelText('Stäng')).toBeTruthy();
    // No heading event ever arrives from jest.setup's subscription, so the screen sits in the
    // state before the first reading — which only sky mode has. It must NOT say "kalibrera"
    // there: that asks the reader to fix something that has not gone wrong yet.
    await waitFor(() => expect(screen.getByText('Söker riktning…')).toBeTruthy());
    // 18 February 2026 is 1 Ramaḍān 1447 in the tabular calendar — and the sky says the
    // crescent is barely a day old, which is the agreement the whole screen is built to show.
    // Month and year share one line now — the year is a nested Text inside the month's, so
    // the match is on the composed string rather than on two separate nodes.
    expect(screen.getByText(/Ramaḍān\s*1447/)).toBeTruthy();
  });

  it('names the phase, and switches the secondary readout to the month, once the ring is asked for', async () => {
    await renderSettled(withProviders(<Manen />));

    await act(async () => {
      await fireEvent.press(screen.getByText('Månaden'));
    });

    // A waxing crescent, in the almanac's own words rather than a percentage. It is the month
    // ring's line: in sky mode the pill belongs to the instrument.
    await waitFor(() => expect(screen.getByText('Tilltagande månskära')).toBeTruthy());
    // The hero stays the date whichever way the instrument is pointed.
    expect(screen.getByText(/Ramaḍān\s*1447/)).toBeTruthy();
    // ...and WHERE the Moon is stays on screen too. That line is a fact about the sky over
    // this place, not a compass reading, so it does not belong to the mode it is read in —
    // and reserving it in both is also what stops the switch moving the dial under the eye.
    expect(screen.queryByText('30 dagar i månaden')).toBeNull();
  });

  it('says when the Moon rises and sets, and how much of it is lit', async () => {
    await renderSettled(withProviders(<Manen />));

    await act(async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Månens detaljer' }));
    });
    expect(screen.getByText(/^(Upp|Ner) \d\d:\d\d/)).toBeTruthy();
  });

  it('keeps the reference almanac behind one tap, and gives all of it up when asked', async () => {
    // The readout used to print every note the almanac produced — up to five sentences under
    // a hero numeral, a status pill and a phase line, on a screen whose argument is a single
    // drawing. What is left on the surface is tonight, plus anything asking to be acted on
    // tonight; the rest is one tap away, in full. A new-moon edge is the stress case: the
    // crescent alert stays primary while the almanac keeps every row.
    await renderSettled(withProviders(<Manen />));

    // A conjunction a fortnight out is not news, and does not get a permanent row.
    expect(screen.queryByText(/^(Fullmåne|Nymåne) \d+/)).toBeNull();

    await act(async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Månens detaljer' }));
    });

    await waitFor(() => expect(screen.getByText(/^(Fullmåne|Nymåne) \d+/)).toBeTruthy());
    for (const heading of ['Månens detaljer', 'I dag', 'Nymånen', 'Kommande', 'Månförmörkelse']) {
      expect(screen.getByRole('header', { name: heading })).toBeTruthy();
    }
    expect(screen.queryByLabelText('Stäng')).toBeNull();
    expect(screen.queryByRole('radio', { name: 'På himlen' })).toBeNull();
    // The two most opaque numbers on the screen — a percentage nobody acts on and an age in
    // dygn that has to be explained — live in here now, not under the date.
    expect(screen.getByText(/% belyst/)).toBeTruthy();
    // The sheet shows the WHOLE list, including the row already on the surface — a door that
    // hides what you could already see is a door you cannot trust.
    expect(screen.getByText(/^(Upp|Ner) \d\d:\d\d/)).toBeTruthy();
    // The row only exists in the sheet now; the surface shows the primary crescent message.
    const both = screen.getAllByText(/^(Upp|Ner) \d\d:\d\d/, { includeHiddenElements: true });
    expect(both.length).toBe(1);

    await act(async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Stäng månens detaljer' }));
    });
    await waitFor(() => expect(screen.queryByText(/^(Fullmåne|Nymåne) \d+/)).toBeNull());
  });

  it.each([
    { open: /^Månens detaljer$/, close: 'Stäng månens detaljer' },
  ])('closes $close with Android back and restores the screen beneath it', async ({ open, close }) => {
    const listen = jest.spyOn(BackHandler, 'addEventListener');
    const focus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
    try {
      await renderSettled(withProviders(<Manen />));
      await fireEvent.press(screen.getByRole('button', { name: open }));
      expect(screen.getByRole('button', { name: close })).toBeTruthy();
      expect(screen.queryByLabelText('Stäng')).toBeNull();
      const handler = listen.mock.calls.filter(([event]) => event === 'hardwareBackPress').at(-1)?.[1];
      expect(handler).toBeDefined();
      await act(async () => { expect(handler?.({ type: 'hardwareBackPress', timeStamp: Date.now() })).toBe(true); });
      expect(screen.queryByRole('button', { name: close })).toBeNull();
      expect(screen.getByLabelText('Stäng')).toBeTruthy();
      // A screen reader goes back to the button it came from, not to the top of the screen.
      focus.mockClear();
      await waitFor(() => expect(focus).toHaveBeenCalledTimes(1));
    } finally {
      listen.mockRestore();
      focus.mockRestore();
    }
  });

  it('answers the crescent question on an evening when someone would be asking it', async () => {
    // The screen only raises the hilāl within a few days of a month's edge — which 1 Ramaḍān
    // is. A regression that dropped the window would leave this the same screen minus its
    // whole reason for existing, and nothing else here would notice.
    await renderSettled(withProviders(<Manen />));
    // 1 Ramaḍān by the calendar, and the crescent's own evening is TONIGHT: at three in the
    // afternoon the honest line is a forecast, whichever side of the month's edge we are on.
    expect(screen.getByText(/^Nymånen bör synas 18 feb\. · bäst \d\d:\d\d · \d+ min efter solnedgången\.$/)).toBeTruthy();
    // A new-moon edge can also have a moonrise row. Keep only the primary crescent message on
    // the screen so the dial and date remain the focus; the complete list is in Almanacka.
    expect(screen.queryByText(/^(Upp|Ner) \d\d:\d\d/)).toBeNull();
    expect(screen.getByText('Månens detaljer')).toBeTruthy();
  });

  it('turns the crescent line into the past once the Moon has set, without claiming a sighting', async () => {
    jest.setSystemTime(Date.UTC(2026, 1, 18, 22));
    await renderSettled(withProviders(<Manen />));
    expect(screen.getByText(/^Nymånen kunde ses först 18 feb\. · /)).toBeTruthy();
    expect(screen.queryByText(/syntes/)).toBeNull();
  });

  it('shows the crescent before the advice to adjust the Hijri date', async () => {
    // 9 March 2027 for a reader who follows a mosque one day behind: 29 Ramaḍān, and the full
    // moon by that date is far enough off for the calendar row to be there as well.
    jest.setSystemTime(Date.UTC(2027, 2, 9, 12));
    await AsyncStorage.setItem('prayerSettings:v1', JSON.stringify({ hijriOffset: -1 }));
    await renderSettled(withProviders(<Manen />));
    await waitFor(() => expect(screen.getByText(/29 Ramaḍān/)).toBeTruthy());
    expect(screen.getByText(/^Nymånen bör synas 9 mars · bäst 18:24/)).toBeTruthy();
    expect(screen.queryByText(/Justera Hijri-datum/)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Månens detaljer' }));
    expect(screen.getByText(/Justera Hijri-datum/)).toBeTruthy();
  });

  it('opens the prayer dock calendar instead of a separate Hijri calendar', async () => {
    await renderSettled(withProviders(<Manen />));
    await fireEvent.press(screen.getByRole('button', { name: /Öppna kalendern/ }));
    expect(router.dismissTo).toHaveBeenCalledWith({ pathname: '/bonetider', params: { calendar: 'open' } });
    expect(screen.queryByRole('button', { name: 'Stäng månaden' })).toBeNull();
  });

  it('releases the heading sensor and display wake lock when reading lunar details', async () => {
    const release = jest.fn();
    const remove = jest.fn();
    jest.mocked(useKeepAwake).mockImplementation(function useMockKeepAwake() {
      useEffect(() => () => { release(); }, []);
    });
    try {
      jest.mocked(Location.watchHeadingAsync).mockImplementation(async cb => {
        cb({ trueHeading: 42, magHeading: 42, accuracy: 3 });
        return { remove };
      });
      await renderSettled(withProviders(<Manen />));
      await waitFor(() => expect(useKeepAwake).toHaveBeenCalled());
      expect(release).not.toHaveBeenCalled();
      await fireEvent.press(screen.getByRole('button', { name: 'Månens detaljer' }));
      await waitFor(() => expect(release).toHaveBeenCalled());
      expect(remove).toHaveBeenCalled();
    } finally {
      jest.mocked(useKeepAwake).mockReset();
    }
  });

  it('names the side to turn toward, and counts the turn down', async () => {
    const emit = headingEmitter();
    await renderSettled(withProviders(<Manen />));
    // Facing 40° anticlockwise of the Moon: the short way back is clockwise — your right.
    await emit(MOON.azimuth - 40);

    await waitFor(() => expect(screen.getByText('40°')).toBeTruthy());
    expect(screen.queryByText('Vrid åt höger')).toBeNull();
    expect(screen.getByLabelText('Vrid åt höger').props.accessibilityLiveRegion).toBe('polite');
    expect(oneOfType(TurnArc, 'turn arc').props.side).toBe('right');
    expect(screen.getByText(/° upp$/)).toBeTruthy();
    expect(screen.getByLabelText(/40 grader kvar, vrid åt höger$/)).toBeTruthy();
  });

  it('names the other side when the Moon is anticlockwise of you', async () => {
    const emit = headingEmitter();
    await renderSettled(withProviders(<Manen />));
    await emit(MOON.azimuth + 40);

    await waitFor(() => expect(screen.getByLabelText('Vrid åt vänster')).toBeTruthy());
    expect(oneOfType(TurnArc, 'turn arc').props.side).toBe('left');
  });

  it('fires once when the phone comes onto the Moon', async () => {
    const emit = headingEmitter();
    await renderSettled(withProviders(<Manen />));
    await emit(MOON.azimuth);

    await waitFor(() => expect(screen.getByLabelText('Du ser mot månen')).toBeTruthy());
    expect(screen.getByText('0°')).toBeTruthy();
    expect(screen.getByLabelText('0 grader från månen')).toBeTruthy();
    expect(allOfType(TurnArc)).toHaveLength(0);
    expect(jest.mocked(hapticSuccess)).toHaveBeenCalledTimes(1);

    // Still on it, a degree over — inside the hysteresis band, so the lock holds and does NOT
    // re-fire. A tap on every frame while the phone is held is the failure this guards.
    await emit(MOON.azimuth + 1);
    expect(jest.mocked(hapticSuccess)).toHaveBeenCalledTimes(1);
  });

  it('keeps the horizon warning on screen even when the bearing is aligned', async () => {
    const night = Date.UTC(2026, 1, 18, 22);
    jest.setSystemTime(night);
    const moon = moonSky(HERE, new Date(night));
    expect(moon.altitude).toBeLessThan(0);
    const emit = headingEmitter();
    await renderSettled(withProviders(<Manen />));
    await emit(moon.azimuth);
    expect(screen.getByText(/^Under horisonten/)).toBeTruthy();
    expect(screen.getByLabelText('Månen är hitåt, men under horisonten')).toBeTruthy();
    expect(screen.queryByLabelText('Du ser mot månen')).toBeNull();
  });

  it('withholds the direction while the compass is still calibrating', async () => {
    const emit = headingEmitter();
    await renderSettled(withProviders(<Manen />));
    // A reading pointing DEAD at the Moon, but with the calibration level the OS uses to say
    // "don't trust me". The same gate that stops the rose turning has to stop the count: a
    // number ticking toward a bearing the dial is refusing to turn to would talk a reader into
    // staring at the wrong patch of sky with full confidence.
    await emit(MOON.azimuth, 0);

    await waitFor(() => expect(screen.getByText('Rör telefonen i en åtta')).toBeTruthy());
    expect(allOfType(TurnReadout)).toHaveLength(0);
    expect(allOfType(TurnArc)).toHaveLength(0);
    expect(jest.mocked(hapticSuccess)).not.toHaveBeenCalled();
  });

  it('keeps saying where the Moon is when there is no compass to turn the dial with', async () => {
    // Refusing the permission is the fast, deterministic way into the state every emulator
    // and every tablet without a magnetometer lands in. The screen must not answer it with an
    // apology: where the Moon stands is a fact about the sky over this place, and the heading
    // only decides whether the DIAL can be turned the right way round.
    //
    // It is the CHECK that has to be denied, not the request: landing on this screen never
    // prompts (see the note on useAim in manen.tsx), so a test that only refuses the prompt
    // would sail past on jest.setup's granted check and never reach this state at all.
    jest.mocked(Location.getForegroundPermissionsAsync).mockReset();
    jest
      .mocked(Location.getForegroundPermissionsAsync)
      .mockImplementation((async () => ({ status: 'denied', granted: false, canAskAgain: true })) as never);
    jest.mocked(Location.requestForegroundPermissionsAsync).mockReset();
    jest
      .mocked(Location.requestForegroundPermissionsAsync)
      .mockImplementation((async () => ({ status: 'denied', granted: false, canAskAgain: true })) as never);

    await renderSettled(withProviders(<Manen />));

    await waitFor(() => expect(screen.getByText(`${Math.round(MOON.azimuth)}° från norr`)).toBeTruthy());
    // One line, asserted whole: the direction is still stated ("I sydost · 19° upp" /
    // "Under horisonten, i sydost"). Anchored at both ends, because the leading "I " half also
    // catches the date block's own "I dag · onsdag …" — the two start alike now that neither
    // of them names the Moon it is about.
    expect(screen.getByText(/^(I .+ · \d+° upp|Under horisonten, i .+)$/)).toBeTruthy();
    // At the pinned instant the Moon stands ~19° up, so the degrees really are on screen —
    // and they are NOT in the pill, which is a polite live region on a screen whose clock
    // ticks every sixty seconds. A rounded altitude rolls over every few minutes, and had
    // TalkBack re-reading the whole line to a reader who had not touched anything.
    expect(screen.getByText(/\d+° upp/)).toBeTruthy();
    // The lock never fires from a dial that is only pointing north.
    expect(jest.mocked(hapticSuccess)).not.toHaveBeenCalled();
    // The refused state is not a dead end: the OS would still listen, so the screen offers
    // the prompt it deliberately did not raise on its own. (Once the OS stops listening,
    // `canAskAgain` false, this becomes the trip to the system settings instead.)
    const offer = screen.getByRole('button', { name: /^Tillåt platsåtkomst/ });
    // ...and it keeps asking. Android grants TWO refusals, so the reader who declines once and
    // presses again must get a second dialog — the failure a boolean `skyChosen` produced, where
    // the second press flipped an already-true flag and nothing happened at all.
    expect(jest.mocked(Location.requestForegroundPermissionsAsync)).not.toHaveBeenCalled();
    for (const expected of [1, 2]) {
      await act(async () => {
        await fireEvent.press(offer);
      });
      await waitFor(() =>
        expect(jest.mocked(Location.requestForegroundPermissionsAsync)).toHaveBeenCalledTimes(expected),
      );
    }
    // The printed caption carries a degree sign; the SPOKEN one must not — a screen reader
    // verbalises it, and Qibla's sibling label spells its units out in words. (Asserted over
    // the whole screen, so a future label that reaches for `°` anywhere trips it.)
    expect(screen.queryByLabelText(/°/)).toBeNull();
  });

  it('offers the place picker instead of a confident reading when there is no real fix', async () => {
    // The same refusal Qibla makes: a fallback city must not print moonrise times as though
    // they were the reader's own.
    jest.mocked(Location.getForegroundPermissionsAsync).mockReset();
    jest
      .mocked(Location.getForegroundPermissionsAsync)
      .mockImplementation((async () => ({ status: 'denied', granted: false })) as never);
    jest.mocked(Location.requestForegroundPermissionsAsync).mockReset();
    jest
      .mocked(Location.requestForegroundPermissionsAsync)
      .mockImplementation((async () => ({ status: 'denied', granted: false })) as never);

    await renderSettled(withProviders(<Manen />));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Välj ort' }).props.accessibilityHint).toBe('Tiderna gäller Stockholm tills du väljer.'),
    );
    expect(router.push).not.toHaveBeenCalled();
  });
});

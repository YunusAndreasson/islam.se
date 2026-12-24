// B-LAYER (UI path): the app's settings plumbing vs. adhan called directly.
//
// Why this isn't a rubber-stamp: the risk in this app is not that adhan computes the
// wrong sun position — that's the library's job. The risk is that the app *feeds adhan
// wrong* somewhere along the path the user actually drives: AsyncStorage → Settings-
// Provider → useSettings → the screen → computePrayerTimes → buildParams → formatTime →
// the rendered time. A swapped madhab, a dropped high-latitude rule, a control that
// isn't wired, a location that never reaches the calculation — all live in that path.
//
// The oracle is adhan invoked directly with hand-written parameters (see prayer-oracle),
// independent of buildParams (the unit under test). If the plumbing mis-wires a setting
// the rendered time diverges from the oracle and the test fails. The expected value
// comes from the library + the spec, not from running the app and pasting its output.
//
// Note on scope: the screen is locked to today's real date, so the *date* axis (seasons,
// DST, the polar circle) and the *method* axis (which is erased in Swedish summer when
// the high-latitude rule takes over) are covered in prayer-times.test.ts, where the date
// is controllable. Here we cover the interactions the user performs on the screen.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Madhab } from 'adhan';

import Berakning from '@/app/(settings)/berakning';
import Installningar from '@/app/(settings)/installningar';
import { IntroProvider } from '@/lib/intro-context';
import { LocationProvider } from '@/lib/location/context';
import { computeNightTimes, type NightKey, NIGHT_ORDER } from '@/lib/night-times';
import {
  formatTime,
  type LatLng,
  PRAYER_LABELS,
  PRAYER_ORDER,
  type PrayerKey,
} from '@/lib/prayer-times';
import { SettingsProvider } from '@/lib/settings/context';
import { DEFAULT_COORDS, DEFAULT_SETTINGS } from '@/lib/settings/types';
import { oracleTimes } from '@/test-utils/prayer-oracle';

// jest.setup mocks expo-location to return this exact coordinate, and it equals
// DEFAULT_COORDS — so in GPS mode (the default) the resolved location is Stockholm
// whether or not the async fix has landed.
const STOCKHOLM: LatLng = { latitude: DEFAULT_COORDS.latitude, longitude: DEFAULT_COORDS.longitude };
const MALMO: LatLng = { latitude: 55.605, longitude: 13.0038 }; // from SWEDISH_CITIES

// The time the screen actually displays for a prayer (its preview cell's testID).
//
// renderSettingsWithBerakning() mounts BOTH screens under one SettingsProvider, and both
// now draw a PreviewStrip — so a testID legitimately matches twice. They must AGREE: two
// screens rendering different times for the same setting and the same location would be
// exactly the wiring bug this file exists to catch. So read every match, assert they are
// one value, and return it.
function shown(key: PrayerKey | NightKey): string {
  const values = screen
    .getAllByTestId(`preview-time-${key}`)
    .map((n) => n.props.children as string);
  expect(new Set(values).size).toBe(1);
  return values[0] as string;
}

/** Is this preview cell on screen at all? (The night rows are conditional.) */
function isShown(key: NightKey): boolean {
  return screen.queryAllByTestId(`preview-time-${key}`).length > 0;
}

function snapshot(): Record<PrayerKey, string> {
  return Object.fromEntries(PRAYER_ORDER.map((k) => [k, shown(k)])) as Record<PrayerKey, string>;
}

// "HH:MM" (sv-SE may use ':' or '.') → minutes since midnight, for ordering/delta checks.
function toMin(hhmm: string): number {
  const [h, m] = hhmm.split(/[:.]/).map(Number);
  // A screen that rendered '–' (an unresolvable polar slot) or a label instead of a time
  // used to flow through here as NaN, and NaN fails every ordering comparison silently —
  // the test went red saying "expected NaN to be greater than NaN", which names nothing.
  if (h === undefined || m === undefined || Number.isNaN(h) || Number.isNaN(m)) {
    throw new Error(`toMin: "${hhmm}" is not an HH:MM time — the screen rendered something else.`);
  }
  return h * 60 + m;
}

async function renderSettings(): Promise<void> {
  await render(
    <SettingsProvider>
      <IntroProvider>
      <LocationProvider>
        <Installningar />
      </LocationProvider>
    </IntroProvider>
    </SettingsProvider>,
  );
  // The header appears only after settings hydrate (loaded flips true).
  await waitFor(() => expect(screen.getByText('Inställningar')).toBeTruthy());
}

// Renders Installningar AND the Beräkning sub-screen side by side so a test
// can drive both UIs against one shared SettingsProvider — the screens are
// separate routes in the app, but the wiring (settings update → useLocation →
// prayer times) is the same across them. Without router context we can't
// actually push between them, so we mount both at once.
async function renderSettingsWithBerakning(): Promise<void> {
  await render(
    <SettingsProvider>
      <IntroProvider>
      <LocationProvider>
        <Installningar />
        <Berakning />
      </LocationProvider>
    </IntroProvider>
    </SettingsProvider>,
  );
  await waitFor(() => expect(screen.getByText('Inställningar')).toBeTruthy());
}

// Each test must start from the persisted defaults: the store writes every change to
// AsyncStorage, so without clearing it a madhab/city picked in one test would hydrate
// into the next and quietly invalidate its "from defaults" assumption.
//
// We also freeze the wall clock. The screen reads `new Date()` internally to compute its
// preview, and each test reads `new Date()` again to build the oracle — adhan's times key
// off the calendar date, so the two must land on the same day. Unfrozen, a run that
// straddles midnight would render the screen on day N while the oracle, a few statements
// later, reads day N+1, producing legitimately different times and a spurious failure.
// Only the Date is faked (timers stay real) so RNTL's waitFor and the providers' async
// hydration behave exactly as in production.
beforeEach(async () => {
  await AsyncStorage.clear();
  jest.useFakeTimers({
    doNotFake: [
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
      'setImmediate',
      'clearImmediate',
      'queueMicrotask',
      'nextTick',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'hrtime',
      'performance',
    ],
  });
  jest.setSystemTime(new Date('2026-05-27T09:00:00Z'));
});

afterEach(() => {
  jest.useRealTimers();
});

describe('settings plumbing matches adhan-direct', () => {
  it('renders exactly the times adhan produces for the default settings', async () => {
    await renderSettings();
    const oracle = oracleTimes(STOCKHOLM, new Date());
    for (const key of PRAYER_ORDER) {
      expect(shown(key)).toBe(formatTime(oracle[key]));
    }
  });
});

describe('changing a setting recomputes the displayed times (the core user flow)', () => {
  it('madhab → Hanafi moves only Asr (later), through the real control', async () => {
    // Beräkning's controls now live in their own pushed screen (since the
    // refactor that gave Beräkning a peer treatment with the Byt plats picker).
    // We render Inställningar AND Berakning under one SettingsProvider so the
    // Hanafi radio (on Berakning) flips the preview times rendered by
    // Installningar — the same wiring contract the original test verified, just
    // across the now-split UI.
    await renderSettingsWithBerakning();
    const before = snapshot();

    await fireEvent.press(screen.getByLabelText(/^ʿAṣr:/));
    await fireEvent.press(screen.getByRole('radio', { name: /Hanafi/ }));

    // Hanafi's longer shadow ratio puts Asr later; nothing else depends on the madhab.
    const oracle = oracleTimes(STOCKHOLM, new Date(), { madhab: Madhab.Hanafi });
    expect(shown('asr')).toBe(formatTime(oracle.asr));
    expect(toMin(shown('asr'))).toBeGreaterThan(toMin(before.asr));
    for (const key of PRAYER_ORDER) {
      if (key === 'asr') continue;
      expect(shown(key)).toBe(before[key]); // untouched by the madhab
    }
  });

  it('opening the city picker keeps GPS and prayer times unchanged', async () => {
    await renderSettings();
    const stockholm = snapshot();
    await fireEvent.press(screen.getByLabelText(/^Plats:/));
    const saved = JSON.parse((await AsyncStorage.getItem('prayerSettings:v1')) ?? '{}');
    expect(saved.locationMode ?? 'gps').toBe('gps');
    for (const key of PRAYER_ORDER) expect(shown(key)).toBe(stockholm[key]);
  });

  it('manual + Malmö renders Malmö times (settings → useLocation → adhan)', async () => {
    // The Byt plats picker (src/app/(settings)/byt-plats.tsx) writes manualLocation
    // through the same settings.update() the inline picker used to call, so the
    // *wiring* is unchanged. We pre-seed the persisted shape rather than driving
    // through the pushed picker screen (which needs full router context); the picker's
    // own UI is tested in screens.test.tsx. If a future change broke the contract
    // (e.g. renaming `manualLocation` or dropping `latitude`), this test catches it
    // because the rendered times would diverge from the oracle.
    await AsyncStorage.setItem(
      'prayerSettings:v1',
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        locationMode: 'manual',
        manualLocation: { name: 'Malmö', latitude: MALMO.latitude, longitude: MALMO.longitude },
      }),
    );
    await renderSettings();
    const oracle = oracleTimes(MALMO, new Date());
    for (const key of PRAYER_ORDER) {
      expect(shown(key)).toBe(formatTime(oracle[key]));
    }
    // Sanity: Malmö's southern Maghrib really differs from Stockholm's.
    const stockholmOracle = oracleTimes(STOCKHOLM, new Date());
    expect(formatTime(oracle.maghrib)).not.toBe(formatTime(stockholmOracle.maghrib));
  });

  // Programmatic per-prayer sweep: a +1-minute adjustment must move exactly its own
  // prayer and leave the other five untouched. Unlike the method (which the high-latitude
  // rule can erase in summer), an adjustment is added unconditionally, so this is robust
  // on any date — and it exercises the Stepper control + the nested-object update path.
  describe('a manual minute adjustment shifts only its own prayer', () => {
    it.each(PRAYER_ORDER)('+1 min on %s moves only that prayer', async (key) => {
      // The minute steppers moved to Beräkning when "Visning & finjustering" was
      // split: Manuella justeringar now sits alongside method/madhab on the
      // Beräkning screen, since it conceptually tweaks the calculation output
      // (adhan's CalculationParameters.adjustments). The Installningar preview
      // is still where the resulting times render, so we mount both under one
      // SettingsProvider and drive the Stepper on Berakning while reading the
      // preview rows on Installningar.
      await renderSettingsWithBerakning();
      const before = snapshot();

      await fireEvent(screen.getByRole('adjustable', { name: new RegExp('^' + PRAYER_LABELS[key]) }),
        'accessibilityAction', { nativeEvent: { actionName: 'increment' } });

      // % 1440 guards the rare day-wrap (e.g. 23:59 → 00:00) so the delta still reads +1.
      expect(toMin(shown(key))).toBe((toMin(before[key]) + 1) % 1440);
      for (const other of PRAYER_ORDER) {
        if (other === key) continue;
        expect(shown(other)).toBe(before[other]);
      }
    });
  });
});

// The night group in the Förhandsvisning. Same B-layer claim as the prayers above: the
// times the SCREEN shows must equal what adhan produces for the same day, so a wiring
// mistake between the toggle, the hook and the row cannot hide behind a plausible-looking
// clock face.
describe('the night times reach the preview only when asked for', () => {
  async function enableNightTimes(): Promise<void> {
    await fireEvent.press(screen.getByRole('switch', { name: /Nattens tider/ }));
    await waitFor(() => expect(isShown('lastThird')).toBe(true));
  }

  it('shows no night rows by default', async () => {
    await renderSettings();
    expect(isShown('middleOfNight')).toBe(false);
    expect(isShown('lastThird')).toBe(false);
  });

  it('renders exactly the times adhan produces, once enabled', async () => {
    await renderSettings();
    await enableNightTimes();

    const night = computeNightTimes(oracleTimes(STOCKHOLM, new Date()));
    for (const key of NIGHT_ORDER) {
      expect(shown(key)).toBe(formatTime(night[key]));
    }
  });

  // The six obligatory rows must be untouched by the toggle — it reveals a group, it does
  // not renumber or recompute the prayers.
  it('leaves the six prayer rows exactly as they were', async () => {
    await renderSettings();
    const before = snapshot();
    await enableNightTimes();
    for (const key of PRAYER_ORDER) expect(shown(key)).toBe(before[key]);
  });
});

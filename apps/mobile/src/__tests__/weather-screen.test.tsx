// Väder, mounted. The forecast is a stub — the decoding has its own suite — so what is held
// here is the screen's one idea: a single instant is on show, the prayers move it, and
// everything on the screen describes it.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { type ReactElement, type ReactNode } from 'react';
import { WeatherScene } from '@/components/weather/WeatherScene';
import { allOfType, hostsOfType } from '@/test-utils/rendered';
import { AppState, type AppStateStatus, useWindowDimensions } from 'react-native';

import Vader from '@/app/vader';
import { hapticSelection } from '@/lib/haptics';
import { IntroProvider } from '@/lib/intro-context';
import { LocationProvider } from '@/lib/location/context';
import { computePrayerTimes, formatTime } from '@/lib/prayer-times';
import { SettingsProvider } from '@/lib/settings/context';
import { DEFAULT_SETTINGS } from '@/lib/settings/types';
import { HOUR, type Forecast, type Weather } from '@/lib/weather/forecast';
import { useWeather } from '@/lib/weather/useWeather';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock('@/lib/haptics', () => ({
  hapticSelection: jest.fn(),
  hapticSuccess: jest.fn(),
  hapticLight: jest.fn(),
  hapticWarning: jest.fn(),
  setHapticsEnabled: jest.fn(),
}));
// The scene travels to a newly chosen instant over a third of a second. What these tests
// hold is where it ends up, so they run as a reader with reduced motion does: it cuts.
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual<typeof import('react-native-reanimated')>('react-native-reanimated');
  // `default` by name: the spread alone drops the Animated namespace every view is built on.
  return { __esModule: true, ...actual, default: actual.default, useReducedMotion: () => true };
});
jest.mock('@/lib/weather/useWeather', () => ({
  useWeather: jest.fn(),
  WeatherProvider: ({ children }: { children: ReactNode }) => children,
}));

const REAL_TIMER_APIS = [
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'nextTick',
  'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback',
  'performance', 'hrtime',
] as const;

// Thursday 17 December 2026, 09:00 in Stockholm: Shurūq is behind, Ẓuhr (11:50) is next,
// the Sun sets before three, and tomorrow is a Friday.
const NOW = Date.UTC(2026, 11, 17, 8, 0, 0);
const STOCKHOLM = { lat: '59.3293', lon: '18.0686', plats: 'Stockholm' };
const KIRUNA = { lat: '67.8558', lon: '20.2253', plats: 'Kiruna' };

const DRY: Weather = {
  icon: 'cloudy', condition: 'Mulet', code: 6, temperature: 3, probability: 10, wind: 4, gust: 6, direction: 225, cloud: 8,
};
const RAIN: Partial<Weather> = { icon: 'rain', condition: 'Regn', code: 19, probability: 90, amount: 1.2 };

/** A forecast that says `DRY` for two days, except where `when` says otherwise. */
function stub(when: (at: number) => Partial<Weather> | undefined = () => undefined): NonNullable<Forecast> {
  const at = (time: number) => (time >= NOW - HOUR && time <= NOW + 48 * HOUR ? { ...DRY, ...when(time) } : undefined);
  const midnight = Date.UTC(2026, 11, 17, 23, 0, 0);
  return {
    at,
    journey: (time: number) => at(time),
    days: Array.from({ length: 8 }, (_, d) => ({
      start: midnight + d * 24 * HOUR, low: -2 - d, high: 3 + d, icon: 'cloudy' as const, condition: 'Mulet', code: 6,
      probability: d === 2 ? 70 : 10,
    })),
    created: NOW - HOUR,
    start: NOW - HOUR,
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

async function open(forecast: Forecast, params: Record<string, string> = STOCKHOLM): Promise<void> {
  jest.mocked(useWeather).mockReturnValue(forecast);
  jest.mocked(useLocalSearchParams).mockReturnValue(params);
  await render(withProviders(<Vader />) as ReactElement);
  await act(async () => { await Promise.resolve(); });
}


describe('Väder', () => {
  beforeEach(async () => {
    jest.mocked(useWindowDimensions).mockReturnValue({ width: 411, height: 914, scale: 2.625, fontScale: 1 });
    jest.useFakeTimers({ now: NOW, doNotFake: [...REAL_TIMER_APIS] });
    await AsyncStorage.clear();
    jest.clearAllMocks();
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.mocked(useLocalSearchParams).mockReturnValue({});
  });

  it('pauses the sky only when fully scrolled away and resumes on return', async () => {
    const original = Object.getOwnPropertyDescriptor(AppState, 'currentState')!;
    Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' });
    try {
      await open(stub());
      const scene = () => allOfType(WeatherScene)[0]!.props.animate;
      const frame = screen.getByLabelText(/^Just nu,/).parent!;
      const scroll = hostsOfType('RCTScrollView')[0]!;
      await fireEvent(frame.parent!, 'layout', { nativeEvent: { layout: { y: 80 } } });
      await fireEvent(frame, 'layout', { nativeEvent: { layout: { y: 16, height: 300 } } });
      const move = (y: number) => fireEvent.scroll(scroll, { nativeEvent: { contentOffset: { x: 0, y } } });
      await move(395);
      expect(scene()).toBe(true);
      await move(396);
      expect(scene()).toBe(false);
      await move(0);
      expect(scene()).toBe(true);
    } finally {
      Object.defineProperty(AppState, 'currentState', original);
    }
  });

  it('opens on the present, at the place the map was showing', async () => {
    await open(stub());
    expect(screen.getByText('Stockholm')).toBeTruthy();
    expect(screen.getByText('Just nu')).toBeTruthy();
    expect(screen.getByText('Mulet')).toBeTruthy();
    // The present needs no way back to itself.
    expect(screen.queryByRole('button', { name: 'Nu' })).toBeNull();
    // The walk is to the next prayer, from half an hour before it.
    expect(screen.getByLabelText(/^Inför Ẓuhr, 11:\d\d till 11:\d\d, Uppehåll hela vägen/)).toBeTruthy();
    expect(screen.getByText('I dag')).toBeTruthy();
    expect(screen.getByText('I morgon')).toBeTruthy();
    expect(screen.getByText('Kommande dagar')).toBeTruthy();
    expect(screen.getByText(/^SMHI · .* · CC BY 4\.0$/)).toBeTruthy();
  });

  it('follows a prayer row, and Nu brings the present back', async () => {
    await open(stub(at => (at > NOW + 5 * HOUR ? { temperature: -4, condition: 'Klart', icon: 'clearNight', code: 1 } : undefined)));
    const maghrib = screen.getAllByRole('button', { name: /^Maghrib, 14:\d\d/ })[0]!;
    await fireEvent.press(maghrib);
    // One tick for the choice, as on the map's dock; none for choosing it again.
    expect(hapticSelection).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getAllByRole('button', { name: /^Maghrib, 14:\d\d/ })[0]!);
    expect(hapticSelection).toHaveBeenCalledTimes(1);
    // The scene now describes Maghrib: its name, its hour, its weather.
    expect(screen.getByText(/^Maghrib 14:\d\d$/)).toBeTruthy();
    expect(screen.getAllByText('−4°').length).toBeGreaterThan(1);
    expect(screen.queryByText('Just nu')).toBeNull();
    // ...and the walk is the one to Maghrib.
    expect(screen.getByLabelText(/^Inför Maghrib/)).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Nu' }));
    expect(screen.getByText('Just nu')).toBeTruthy();
    expect(hapticSelection).toHaveBeenCalledTimes(2);
  });

  it('opens on the prayer the map was parked on', async () => {
    const dhuhr = computePrayerTimes({ latitude: 59.3293, longitude: 18.0686 }, new Date(NOW), DEFAULT_SETTINGS).dhuhr;
    await open(stub(), { ...STOCKHOLM, at: String(dhuhr.getTime()) });
    expect(screen.getByText('Ẓuhr ' + formatTime(dhuhr))).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Nu' })).toBeTruthy();
    expect(screen.getByLabelText(/^Inför Ẓuhr/)).toBeTruthy();
  });

  it('names Friday for what happens on it', async () => {
    await open(stub());
    // Tomorrow's noon prayer: the walk card says which prayer it is that day.
    const friday = screen.getAllByRole('button', { name: /^Ẓuhr, 11:\d\d/ }).at(-1)!;
    await fireEvent.press(friday);
    expect(screen.getByLabelText(/^Inför Ẓuhr, Jumuʿah,/)).toBeTruthy();
    // And the week's first row is that Friday, with the weather at the prayer.
    expect(screen.getByLabelText(/^fredag 18\s?dec\., Jumuʿah, .*lägst −2°, högst 3°.*11:\d\d · 3°$/)).toBeTruthy();
  });

  it('offers the words for rain only while it is raining where the reader stands', async () => {
    await open(stub(at => (at < NOW + 2 * HOUR ? RAIN : undefined)));
    const row = screen.getByRole('button', { name: /^När det regnar/ });
    expect(row.props.accessibilityState).toMatchObject({ expanded: false });
    await fireEvent.press(row);
    const open_ = screen.getByRole('button', { name: /^När det regnar/ });
    expect(open_.props.accessibilityState).toMatchObject({ expanded: true });
    expect(within(open_).getByText(/Å Allah/)).toBeTruthy();
    expect(within(open_).getByText(/Bukhārī/)).toBeTruthy();
    // Moved to a dry afternoon, the row goes: it is not a forecast of what to say.
    await fireEvent.press(screen.getAllByRole('button', { name: /^Maghrib, 14:\d\d/ })[0]!);
    expect(screen.queryByRole('button', { name: /^När det regnar/ })).toBeNull();
  });

  it('says what falls between two prayers', async () => {
    // Rain from three to four: after Maghrib (14:54), over before ʿIshāʾ (17:20).
    const three = Date.UTC(2026, 11, 17, 14, 0, 0);
    await open(stub(at => (at > three && at <= three + HOUR ? RAIN : undefined)));
    expect(screen.getByText('Regn 15:00–16:00')).toBeTruthy();
  });

  it('steps the day strip by the hour for a screen reader', async () => {
    await open(stub());
    // The strip draws once it knows its width.
    await fireEvent(screen.getByTestId('day-strip'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 379, height: 0 } } });
    const strip = screen.getByRole('adjustable', { name: 'Dygnet' });
    expect(strip.props.accessibilityValue.text).toMatch(/^Nu, Mulet/);
    await fireEvent(strip, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(screen.getByRole('adjustable', { name: 'Dygnet' }).props.accessibilityValue.text).toMatch(/^10:00, Mulet/);
    // Over the scene, and under the cursor on the strip's own axis.
    expect(screen.getAllByText('10:00')).toHaveLength(2);
    await fireEvent(screen.getByRole('adjustable', { name: 'Dygnet' }), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(screen.getByText('Just nu')).toBeTruthy();
  });

  it('keeps the prayers in the order they happen through a polar night', async () => {
    await open(stub(), KIRUNA);
    expect(screen.getByText('Kiruna')).toBeTruthy();
    const times = screen.getAllByRole('button', { name: /^(Nästa bön, )?(Fajr|Shurūq|Ẓuhr|ʿAṣr|Maghrib|ʿIshāʾ), \d\d:\d\d/ })
      .map(row => (row.props.accessibilityLabel as string).match(/\d\d:\d\d/)![0]);
    // Two cards, each in clock order.
    const today = times.slice(0, times.findIndex((time, i) => i > 0 && time < times[i - 1]!));
    expect(today.length).toBeGreaterThan(0);
    expect([...today].sort()).toEqual(today);
  });

  it('lays out on a narrow screen at twice the text size', async () => {
    jest.mocked(useWindowDimensions).mockReturnValue({ width: 320, height: 640, scale: 2, fontScale: 2 });
    await open(stub(() => ({ ...RAIN, wind: 12, gust: 19 })));
    expect(screen.getByText('Just nu')).toBeTruthy();
    expect(screen.getByLabelText(/^Nederbörd, 90 procents risk, 1,2 millimeter i timmen$/)).toBeTruthy();
    expect(screen.getByLabelText(/^sydvästlig vind, 12 meter per sekund, byar 19$/)).toBeTruthy();
  });

  it('waits for a forecast before saying there is none', async () => {
    jest.useFakeTimers({ now: NOW });
    jest.mocked(useWeather).mockReturnValue(undefined);
    jest.mocked(useLocalSearchParams).mockReturnValue(STOCKHOLM);
    await render(withProviders(<Vader />) as ReactElement);
    expect(screen.getByLabelText('Hämtar prognosen')).toBeTruthy();
    expect(screen.queryByText('Prognosen är inte tillgänglig just nu.')).toBeNull();
    await act(async () => { jest.advanceTimersByTime(8000); });
    expect(screen.getByText('Prognosen är inte tillgänglig just nu.')).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('waits again when the reader returns and the forecast has run out', async () => {
    jest.useFakeTimers({ now: NOW });
    jest.mocked(useWeather).mockReturnValue(stub());
    jest.mocked(useLocalSearchParams).mockReturnValue(STOCKHOLM);
    await render(withProviders(<Vader />) as ReactElement);
    await act(async () => { jest.advanceTimersByTime(8000); });
    const missing = () => screen.queryByText('Prognosen är inte tillgänglig just nu.');
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const listeners = jest.mocked(AppState.addEventListener).mock.calls.filter(([type]) => type === 'change');
    const turn = (state: AppStateStatus) => act(async () => { for (const [, listener] of listeners) listener(state); });
    const leaveAndReturn = async () => { await turn('background'); await turn('active'); };
    jest.mocked(useWeather).mockReturnValue(undefined);
    await leaveAndReturn();
    expect(screen.getByLabelText('Hämtar prognosen')).toBeTruthy();
    expect(missing()).toBeNull();
    await act(async () => { jest.advanceTimersByTime(8000); });
    expect(missing()).toBeTruthy();
    // And once more: every return asks the server again.
    await leaveAndReturn();
    expect(missing()).toBeNull();
  });

  it('offers a place, and speaks of no forecast, while none is chosen', async () => {
    await open(undefined, {});
    expect(screen.getByText('Välj en ort för att se prognosen.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Välj ort' }).props.accessibilityHint).toBeUndefined();
  });

  it('says whose forecast it is and when it was made, and opens how', async () => {
    await open(stub());
    const source = screen.getByRole('button', { name: 'Prognos från SMHI, 17 dec. 08:00' });
    expect(source.props.accessibilityHint).toBe('Visar hur prognosen är gjord');
    await fireEvent.press(source);
    expect(screen.getByText(/^Prognosen gäller en ruta på ungefär en mil/)).toBeTruthy();
  });
});

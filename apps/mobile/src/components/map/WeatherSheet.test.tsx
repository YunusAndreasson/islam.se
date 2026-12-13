import { expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { Dimensions } from 'react-native';
import { computePrayerTimes, formatTime } from '@/lib/prayer-times';
import { DEFAULT_SETTINGS } from '@/lib/settings/types';
import { HOUR, type Weather } from '@/lib/weather/forecast';
import { WeatherSheet } from './WeatherSheet';

const point = { latitude: 59.33, longitude: 18.07 };
const now = Date.UTC(2026, 5, 14, 8);
const timetable = (day: number) => computePrayerTimes(point, new Date(now + day*24*HOUR), DEFAULT_SETTINGS);
const times = timetable(0);
const previous = timetable(-1);
const tomorrow = timetable(1);
const next = { key: 'dhuhr' as const, at: times.dhuhr.getTime(), nextDay: false };
const props = { point, now, times, previous, tomorrow, next, place: 'Stockholm', live: true, onClose: jest.fn() };
const at = (): Weather => ({ icon: 'rain', condition: 'Regn', temperature: 7, wind: 4, gust: 12, probability: 70, amount: 0.5 });
const forecast = { at, journey: at, created: now };

it('shows the journey, lets readers inspect a specific hour and prayer, and closes locally', async () => {
  await render(<WeatherSheet {...props} forecast={forecast} />);
  expect(screen.getByText('Stockholm')).toBeTruthy();
  expect(screen.getByText('Just nu')).toBeTruthy();
  expect(screen.getByLabelText(/Inför Ẓuhr.*70 % risk för nederbörd.*byar 12 m\/s/)).toBeTruthy();
  expect(screen.getByText('0,5 mm/h')).toBeTruthy();
  expect(screen.queryByText(/Halvtimmen|Nederbörd|Byvind|Förenklat/)).toBeNull();
  const credit = screen.getByText(/SMHI.*CC BY 4.0/);
  await fireEvent.press(credit);
  expect(screen.getByText(/Förenklat/)).toBeTruthy();
  await fireEvent.press(credit);
  const original = screen.getAllByText('7°').length;
  const hour = screen.getByRole('button', { name: /^11:00,/ });
  await fireEvent.press(hour);
  expect(screen.getAllByText('7°')).toHaveLength(original);
  expect(screen.getAllByText('12 m/s')).toHaveLength(2);
  await fireEvent.press(hour);
  const prayer = screen.getByRole('button', { name: /^Nästa bön, Ẓuhr/ });
  await fireEvent.press(prayer);
  expect(screen.getAllByText('7°')).toHaveLength(original);
  expect(screen.getAllByText('12 m/s')).toHaveLength(2);
  await fireEvent.press(prayer);
  expect(screen.getAllByText('12 m/s')).toHaveLength(1);
  await fireEvent.press(screen.getByRole('button', { name: 'Stäng' }));
  expect(props.onClose).toHaveBeenCalled();
});

it('distinguishes preview time, next-day Fajr and missing measurements from zero', async () => {
  const dry = (): Weather => ({ icon: 'clearNight', temperature: -4, condition: 'Klart', wind: 0 });
  await render(<WeatherSheet {...props} live={false} forecast={{ ...forecast, at: dry, journey: dry }}
    next={{ key: 'fajr', at: tomorrow.fajr.getTime(), nextDay: true }} />);
  expect(screen.getByText('Just nu')).toBeTruthy();
  expect(screen.queryByText(/Vald tid/)).toBeNull();
  expect(screen.getByText(formatTime(new Date(tomorrow.fajr.getTime()-HOUR/2)) + '–' + formatTime(tomorrow.fajr))).toBeTruthy();
  expect(screen.getAllByText('0 m/s').length).toBeGreaterThan(1);
  expect(screen.queryByText('0 %')).toBeNull();
  expect(screen.getAllByText('−4°').length).toBeGreaterThan(1);
  expect(screen.queryByLabelText(/^Nästa bön/)).toBeNull();
});

it('handles an expired forecast while open', async () => {
  await render(<WeatherSheet {...props} forecast={undefined} />);
  expect(screen.getByText(/inte tillgänglig/)).toBeTruthy();
  expect(screen.queryByText('Timvis')).toBeNull();
});

it('omits unavailable polar slots and keeps the remaining hours interactive', async () => {
  const polar = computePrayerTimes({ latitude: 67.85, longitude: 20.22 }, new Date(now), DEFAULT_SETTINGS);
  polar.sunrise = new Date(NaN);
  const sparse = {
    ...forecast,
    at: (t: number) => t === now + HOUR ? undefined : at(),
    journey: () => undefined,
  };
  await render(<WeatherSheet {...props} times={polar} forecast={sparse} />);
  expect(screen.queryByText(/Inför/)).toBeNull();
  expect(screen.getByRole('button', { name: /Prognos saknas/ }).props.accessibilityState.disabled).toBe(true);
  expect(screen.getByRole('button', { name: /^12:00,/ })).toBeTruthy();
  expect(screen.getAllByLabelText(/^Shurūq,/)).toHaveLength(1); // tomorrow only
});

it('uses only the remaining trip time and removes the rain band on a dry day', async () => {
  const dry = () => ({ ...at(), icon: 'sunny' as const, condition: 'Klart', probability: 0, amount: 0 });
  const journey = jest.fn<(time: number, from?: number) => Weather>(dry);
  const from = next.at - 5*60_000;
  await render(<WeatherSheet {...props} now={from} forecast={{ ...forecast, at: dry, journey }} />);
  expect(journey).toHaveBeenCalledWith(next.at, from);
  expect(screen.getByText(formatTime(new Date(from)) + '–' + formatTime(times.dhuhr))).toBeTruthy();
  expect(screen.getAllByText('0 %')).toHaveLength(13); // trip and two days of prayer slots
});

it('distinguishes the two local 02:00 readings at the autumn clock change', async () => {
  await render(<WeatherSheet {...props} now={Date.UTC(2026, 9, 24, 23)} next={null} forecast={forecast} />);
  expect(screen.getByText('02:00¹')).toBeTruthy();
  expect(screen.getByText('02:00²')).toBeTruthy();
  expect(screen.getByRole('button', { name: /^02:00 andra gången/ })).toBeTruthy();
});

it('includes after-midnight prayers on their actual civil date in the north', async () => {
  const kiruna = { latitude: 67.85, longitude: 20.22 };
  const day = (offset: number) => computePrayerTimes(kiruna, new Date(now + offset*24*HOUR), DEFAULT_SETTINGS);
  const preceding = day(-1);
  const today = day(0);
  const late = { key: 'maghrib' as const, at: preceding.maghrib.getTime(), previousDay: true as const, nextDay: false };
  await render(<WeatherSheet {...props} point={kiruna} place="Kiruna" now={late.at - 10*60_000}
    previous={preceding} times={today} tomorrow={day(1)} next={late} forecast={forecast} />);
  expect(screen.getByRole('button', { name: /^Nästa bön, Maghrib/ }).props.accessibilityLabel)
    .toContain(formatTime(preceding.maghrib));
  expect(screen.queryByRole('button', { name: new RegExp('^Maghrib, ' + formatTime(preceding.maghrib) + ',') })).toBeNull();
});

it('previews the walk before a selected prayer instead of a zero-length interval', async () => {
  const journey = jest.fn<(time: number, from?: number) => Weather>(at);
  await render(<WeatherSheet {...props} live={false} now={next.at} forecast={{ ...forecast, journey }} />);
  expect(journey).toHaveBeenCalledWith(next.at, next.at - HOUR/2);
  expect(screen.getByText(formatTime(new Date(next.at - HOUR/2)) + '–' + formatTime(times.dhuhr))).toBeTruthy();
});

it('keeps Just nu on current weather while a future prayer is selected', async () => {
  jest.useFakeTimers({ now });
  try {
    const weatherAt = (t: number) => t === now ? at() : { ...at(), temperature: 15 };
    await render(<WeatherSheet {...props} live={false} now={next.at} forecast={{ ...forecast, at: weatherAt }} />);
    expect(screen.getByLabelText(/^Stockholm, Just nu, Regn, 7°/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Nästa bön, Ẓuhr, .*15°/ })).toBeTruthy();
  } finally {
    jest.useRealTimers();
  }
});

it('highlights tomorrow’s Fajr after Isha and omits unavailable later hours', async () => {
  const fajr = tomorrow.fajr.getTime();
  const evening = times.isha.getTime() + 60_000;
  const limited = { ...forecast, at: (t: number) => t <= fajr ? at() : undefined };
  await render(<WeatherSheet {...props} now={evening} forecast={limited}
    next={{ key: 'fajr', at: fajr, nextDay: true }} />);
  expect(screen.getByText('I morgon')).toBeTruthy();
  expect(screen.getByLabelText(/^Inför Fajr, i morgon, /)).toBeTruthy();
  expect(screen.getByText('i morgon')).toBeTruthy();
  const prayer = screen.getByRole('button', { name: /^Nästa bön, Fajr,/ });
  expect(prayer.props.accessibilityLabel).toContain(formatTime(tomorrow.fajr));
  await fireEvent.press(prayer);
  expect(prayer.props.accessibilityState.expanded).toBe(true);
  expect(screen.getAllByLabelText(/^Ẓuhr,/)).toHaveLength(1);
});

it('omits tomorrow when no further forecast is available', async () => {
  const limited = { ...forecast, at: (t: number) => t < tomorrow.fajr.getTime() ? at() : undefined };
  await render(<WeatherSheet {...props} forecast={limited} />);
  expect(screen.queryByText('I morgon')).toBeNull();
});

it('marks midnight in the hourly chart without replacing the clock reading', async () => {
  await render(<WeatherSheet {...props} forecast={forecast} />);
  expect(screen.getByText('15 juni')).toBeTruthy();
  expect(screen.getByRole('button', { name: /^00:00, 15 juni,/ })).toBeTruthy();
});

it('keeps an overnight walk range together with the day beside the prayer', async () => {
  const midnight = Date.UTC(2026, 5, 14, 22);
  await render(<WeatherSheet {...props} now={midnight - HOUR / 2} forecast={forecast}
    next={{ key: 'isha', at: midnight + HOUR / 4, nextDay: false }} />);
  expect(screen.getByText('23:45–00:15')).toBeTruthy();
  expect(screen.getByLabelText(/^Inför ʿIshāʾ, i morgon, 23:45–00:15,/)).toBeTruthy();
});

it('keeps weather units and expansion available on narrow screens with large text', async () => {
  const previousWindow = Dimensions.get('window');
  Dimensions.set({ window: { ...previousWindow, width: 320, fontScale: 2 } });
  try {
    const snow = () => ({ ...at(), temperature: -18, probability: 100, wind: 14 });
    await render(<WeatherSheet {...props} forecast={{ ...forecast, at: snow }} />);
    const prayer = screen.getByRole('button', { name: /^Nästa bön, Ẓuhr/ });
    for (const text of ['−18°', '100 %', '14 m/s']) expect(within(prayer).getByText(text)).toBeTruthy();
    await fireEvent.press(prayer);
    expect(prayer.props.accessibilityState.expanded).toBe(true);
  } finally {
    Dimensions.set({ window: previousWindow });
  }
});

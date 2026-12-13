import { expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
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
  expect(screen.getByLabelText(/Inför Ẓuhr.*70 % risk för nederbörd.*byar 12 m\/s/)).toBeTruthy();
  expect(screen.getByText('0,5 mm/h')).toBeTruthy();
  expect(screen.getByText(/Prognos från SMHI/)).toBeTruthy();
  const hour = screen.getByRole('button', { name: /^11:00,/ });
  await fireEvent.press(hour);
  expect(screen.getAllByText('12 m/s')).toHaveLength(2);
  await fireEvent.press(hour);
  const prayer = screen.getByRole('button', { name: /^Nästa bön, Ẓuhr/ });
  await fireEvent.press(prayer);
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
  expect(screen.getByText(/Vald tid/)).toBeTruthy();
  expect(screen.getByText('15 juni · ' + formatTime(tomorrow.fajr))).toBeTruthy();
  expect(screen.getByText('0 m/s')).toBeTruthy();
  expect(screen.queryByText('0 %')).toBeNull();
  expect(screen.getAllByText('−4°').length).toBeGreaterThan(1);
  expect(screen.queryByLabelText(/^Nästa bön/)).toBeNull();
});

it('handles an expired forecast while open', async () => {
  await render(<WeatherSheet {...props} forecast={undefined} />);
  expect(screen.getByText(/inte tillgänglig/)).toBeTruthy();
  expect(screen.queryByText('Timme för timme')).toBeNull();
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
  expect(screen.queryByLabelText(/^Shurūq,/)).toBeNull();
});

import type { PrayerTimes } from 'adhan';
import { PRAYER_ORDER } from '../prayer-times';
import { HOUR, type Forecast } from './forecast';

// Use epoch hours, including both occurrences of a repeated local hour.
// Keep internal gaps in place so the line never bridges missing observations.
export function hourlyForecast(forecast: NonNullable<Forecast>, now: number) {
  const start = Math.floor(now / HOUR) * HOUR;
  const samples = Array.from({ length: 25 }, (_, i) => {
    const at = i === 0 ? now : start + i * HOUR;
    return { at, weather: forecast.at(at) };
  });
  while (samples.length && !samples[samples.length - 1]?.weather) samples.pop();
  return samples;
}

export function prayerSlots(days: PrayerTimes[], now: number, last: number) {
  return days.flatMap(day => PRAYER_ORDER.map(key => ({ key, at: day[key].getTime() })))
    .filter(({ at }) => at >= now && at <= last)
    .sort((a, b) => a.at - b.at);
}

export function prayerMarkers(days: PrayerTimes[], now: number, last: number) {
  const firstHour = (Math.floor(now / HOUR) + 1) * HOUR;
  return prayerSlots(days, now, last).map(({ key, at }) => ({
    key, at,
    // The first column is the selected instant, often partway through an hour.
    index: at < firstHour ? (at - now) / (firstHour - now) : 1 + (at - firstHour) / HOUR,
  }));
}

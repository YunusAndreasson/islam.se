import type { PrayerTimes } from 'adhan';
import { PRAYER_LABELS, type NextPrayer } from './prayer-times';
import { relativeDayLabel } from './relative-day';
import { startOfZoneDay } from './zone-time';

// A timetable's Fajr can be this evening, and its Isha can fall after midnight.
// Label the prayer by its actual day, independent of the selected timetable.
export function prayerDayLabel(at: number, todayStart: number) {
  const offset = Math.round((startOfZoneDay(at) - todayStart) / 86_400_000);
  return offset === 0 ? null : relativeDayLabel(offset);
}

export function prayerCountdown(ms: number) {
  if (ms <= 0) return { kind: 'now', text: 'nu' } as const;
  if (ms < 60_000) return { kind: 'soon', text: 'om mindre än 1 min' } as const;

  const minutes = Math.round(ms / 60_000);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const text = 'om ' + [h && h + ' tim', m && m + ' min'].filter(Boolean).join(' ');
  return { kind: 'duration', h, m, text } as const;
}

// Keep sunrise out of the prayer order. Only the live summary counts down to it.
export function activeFajrEnd(now: number, days: [PrayerTimes, PrayerTimes, PrayerTimes]): NextPrayer | null {
  for (const [index, day] of days.entries()) {
    const at = day.sunrise.getTime();
    if (day.fajr.getTime() <= now && now < at) {
      return { key: 'sunrise', at, nextDay: index === 2, ...(index === 0 && { previousDay: true }) };
    }
  }
  return null;
}

export function cityComparison(event: Pick<NextPrayer, 'key' | 'at'>, home: PrayerTimes, label: string) {
  const local = home[event.key].getTime();
  const minutes = Math.floor(event.at / 60000) - Math.floor(local / 60000);
  if (!Number.isFinite(minutes) || Math.abs(minutes) < 2) return;
  const name = event.key === 'sunrise' ? 'Soluppgång' : PRAYER_LABELS[event.key];
  const h = Math.floor(Math.abs(minutes) / 60);
  const m = Math.abs(minutes) % 60;
  const span = [h && `${h} tim`, m && `${m} min`].filter(Boolean).join(' ');
  return `${name} ${span} ${minutes > 0 ? 'senare' : 'tidigare'} än i ${label}`;
}

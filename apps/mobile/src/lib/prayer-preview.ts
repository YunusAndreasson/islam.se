import type { PrayerTimes } from 'adhan';
import { PRAYER_ORDER, type PrayerKey } from './prayer-times';
import { zoneParts } from './zone-time';

export type PrayerSelection = { key: PrayerKey; at: number };

export function prayerDateKey(ms: number): string {
  const { y, mo, d } = zoneParts(ms);
  return [y, String(mo).padStart(2, '0'), String(d).padStart(2, '0')].join('-');
}

// An expired widget must never silently open a different day's prayer.
export function widgetPrayer(value: unknown, now: number): PrayerKey | undefined {
  if (typeof value !== 'string') return;
  const [day, key, ...extra] = value.split('/');
  if (extra.length || day !== prayerDateKey(now)) return;
  return PRAYER_ORDER.find(k => k !== 'sunrise' && k === key);
}

// Schedules can overlap at high latitudes. Compare absolute instants across
// all three dates instead of stepping through array indices.
export function adjacentPrayer(
  days: [PrayerTimes, PrayerTimes, PrayerTimes], now: number, direction: -1 | 1,
) {
  let best: (PrayerSelection & { scheduleOffset: number }) | undefined;
  for (const [index, day] of days.entries()) {
    for (const key of PRAYER_ORDER) {
      if (key === 'sunrise') continue;
      const at = day[key].getTime();
      if (!Number.isFinite(at) || (at - now) * direction <= 0) continue;
      if (!best || (at - best.at) * direction < 0) best = { key, at, scheduleOffset: index - 1 };
    }
  }
  return best;
}

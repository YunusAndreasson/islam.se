import { describe, expect, it } from '@jest/globals';

import { alertContent } from '@/lib/alert-copy';

import { type LatLng, PRAYER_LABELS } from '@/lib/prayer-times';
import { DEFAULT_SETTINGS, type PrayerSettings } from '@/lib/settings/types';
import { oracleTimes } from '@/test-utils/prayer-oracle';
import {
  buildPrayerActivityProps,
  isWithinLiveActivityWindow,
  LIVE_ACTIVITY_WINDOW_MS,
  prayerActivityPropsAt,
} from './live-activity';
import { buildPayloadAt, liveActivityPayloadAt } from './payload';

const STOCKHOLM: LatLng = { latitude: 59.3293, longitude: 18.0686 };
const KIRUNA: LatLng = { latitude: 67.8558, longitude: 20.2253 };
// A spring day where every Stockholm prayer is computable — a stable reference.
const SPRING_DAY = new Date(2026, 2, 20); // 20 Mar 2026
// Midnight sun: polar slots are unresolved Invalid Dates under the 'unresolved' rule.
const MIDSUMMER = new Date(2026, 5, 21); // 21 Jun 2026

function settings(overrides: Partial<PrayerSettings> = {}): PrayerSettings {
  return { ...DEFAULT_SETTINGS, ...overrides };
}

describe('isWithinLiveActivityWindow', () => {
  const now = new Date(2026, 2, 20, 12, 0, 0).getTime();

  it('accepts a prayer just inside the window and rejects one just outside', () => {
    // Boundary contract: the window is (0, LIVE_ACTIVITY_WINDOW_MS] — an activity an
    // hour out is glanceable, one at 60 min + 1 ms is not yet.
    expect(isWithinLiveActivityWindow(now + LIVE_ACTIVITY_WINDOW_MS, now)).toBe(true);
    expect(isWithinLiveActivityWindow(now + LIVE_ACTIVITY_WINDOW_MS + 1, now)).toBe(false);
    expect(isWithinLiveActivityWindow(now + 1, now)).toBe(true);
  });

  it('rejects a prayer that has already passed — a countdown to the past is nonsense', () => {
    expect(isWithinLiveActivityWindow(now, now)).toBe(false);
    expect(isWithinLiveActivityWindow(now - 1, now)).toBe(false);
  });

  it('rejects null (unresolved polar slot — nothing to count down to)', () => {
    expect(isWithinLiveActivityWindow(null, now)).toBe(false);
  });
});

describe('buildPrayerActivityProps', () => {
  const ref = oracleTimes(STOCKHOLM, SPRING_DAY);

  it('builds the native countdown for a previous day’s slot and names the following prayer', () => {
    const coords = { latitude: 67.86, longitude: 20.23 };
    const now = Date.parse('2026-06-02T00:01:00+02:00');
    expect(prayerActivityPropsAt(coords, settings(), now, 'Kiruna')).toMatchObject({
      nextKey: 'maghrib',
      nextTime: '00:15',
      followingArabic: PRAYER_LABELS.isha,
      followingTime: '00:16',
    });
  });

  it('inside the window, produces a countdown anchored at now and ending at the prayer', () => {
    const now = ref.asr.getTime() - 30 * 60 * 1000; // 30 min before ʿAṣr
    const payload = buildPayloadAt(STOCKHOLM, settings(), now, 'Stockholm');
    const props = buildPrayerActivityProps(payload, now);

    expect(props).not.toBeNull();
    expect(props?.nextKey).toBe('asr');
    expect(props?.nextArabic).toBe(PRAYER_LABELS.asr);
    // The system renders timerInterval [startedAtMs, nextAtMs] and shows `upper − now`
    // for any lower bound already past. The UPPER bound must be the prayer exactly, or
    // the countdown is wrong; the lower bound is anchored at the moment the prayer
    // entered the window so refreshes don't perturb it (see the stability test below).
    expect(props?.nextAtMs).toBe(ref.asr.getTime());
    expect(props?.startedAtMs).toBe(ref.asr.getTime() - LIVE_ACTIVITY_WINDOW_MS);
    expect(props?.startedAtMs).toBeLessThanOrEqual(now);
    expect(props?.isMarker).toBe(false);
  });

  it('produces identical props for every instant inside the window', () => {
    // THE REASON THIS MATTERS: syncPrayerLiveActivity runs on every foreground and skips
    // the ActivityKit update when the props are unchanged, because iOS budgets Live
    // Activity updates. An earlier version put `now` in startedAtMs, so every single
    // foreground looked like a content change and spent an update rendering the exact
    // same countdown. If this test fails, that waste is back.
    const target = ref.asr.getTime();
    const payloadAt = (at: number) => buildPayloadAt(STOCKHOLM, settings(), at, 'Stockholm');
    const first = buildPrayerActivityProps(payloadAt(target - 59 * 60_000), target - 59 * 60_000);
    const later = buildPrayerActivityProps(payloadAt(target - 60_000), target - 60_000);
    expect(first).not.toBeNull();
    expect(later).toEqual(first);
  });

  // Sunrise stays on the timetable. A countdown must wait for the next obligatory prayer.
  it('targets sunrise only during the last hour of Fajr on iOS', () => {
    const sunrise = ref.sunrise.getTime();
    const ios = (now: number) => prayerActivityPropsAt(STOCKHOLM, settings(), now, 'Stockholm', liveActivityPayloadAt);
    expect(ios(sunrise - LIVE_ACTIVITY_WINDOW_MS - 1)).toBeNull();
    expect(ios(sunrise - LIVE_ACTIVITY_WINDOW_MS)).toMatchObject({
      nextKey: 'sunrise', isMarker: true, nextAtMs: sunrise, followingArabic: PRAYER_LABELS.dhuhr,
    });
    expect(ios(sunrise)).toBeNull();
    expect(prayerActivityPropsAt(STOCKHOLM, settings(), sunrise - 1, 'Stockholm')).toBeNull();
  });

  it('does not start a prayer countdown before sunrise when Ẓuhr is still hours away', () => {
    const now = ref.sunrise.getTime() - 10 * 60_000;
    const payload = buildPayloadAt(STOCKHOLM, settings(), now, 'Stockholm');
    expect(buildPrayerActivityProps(payload, now)).toBeNull();
  });

  it('returns null outside the window — no activity hours before a prayer', () => {
    const now = ref.asr.getTime() - LIVE_ACTIVITY_WINDOW_MS - 60_000;
    const payload = buildPayloadAt(STOCKHOLM, settings(), now, 'Stockholm');
    expect(buildPrayerActivityProps(payload, now)).toBeNull();
  });

  it('counts down to Fajr in the early morning (the day’s first prayer must appear)', () => {
    const tomorrow = oracleTimes(STOCKHOLM, new Date(2026, 2, 21));
    const now = tomorrow.fajr.getTime() - 30 * 60 * 1000;
    const payload = buildPayloadAt(STOCKHOLM, settings(), now, 'Stockholm');
    const props = buildPrayerActivityProps(payload, now);

    expect(props?.nextKey).toBe('fajr');
    expect(props?.isMarker).toBe(false);
    expect(props?.nextAtMs).toBe(tomorrow.fajr.getTime());
  });

  it('resolves Fajr on a synthetic nextIsTomorrow payload (defensive rollover branch)', () => {
    // In production nextIsTomorrow only holds between Isha and midnight, and Fajr is
    // never under an hour from then — but if that ever changed (calculation methods,
    // polar rules), the rows carry no isNext flag and the props must still resolve to
    // Fajr rather than silently returning null.
    const now = new Date(2026, 2, 20, 23, 30).getTime();
    const payload = buildPayloadAt(STOCKHOLM, settings(), now, 'Stockholm');
    const synthetic = {
      ...payload,
      nextIsTomorrow: true,
      nextAtMs: now + 30 * 60 * 1000,
      rows: payload.rows.map((r) => ({ ...r, isNext: false })),
    };
    const props = buildPrayerActivityProps(synthetic, now);
    expect(props?.nextKey).toBe('fajr');
    expect(props?.isMarker).toBe(false);
  });

  describe('the view once the prayer has arrived', () => {
    const now = ref.asr.getTime() - 30 * 60 * 1000;
    const payload = buildPayloadAt(STOCKHOLM, settings(), now, 'Stockholm');
    const following = buildPayloadAt(STOCKHOLM, settings(), ref.asr.getTime() + 1, 'Stockholm');

    // A cross-surface contract: at the prayer the banner flips to this title while the
    // lead-0 alert for the same prayer lands on the same Lock Screen. If they ever say
    // different things, one of them is wrong.
    it('says what the lead-0 alert says', () => {
      const props = buildPrayerActivityProps(payload, now, following);
      expect(props?.arrivedTitle).toBe(alertContent('asr', ref.asr, 0).title);
      expect(props?.arrivedTitle).toBe(`Dags för ${PRAYER_LABELS.asr}`);
    });

    // This used to be pinned the other way: a previous version shipped after* props behind
    // a hard-coded `const advanced = false`, because without ActivityKit's stale state the
    // extension could never show them. `isStale` exists now (expo-widgets ≥ 57.0.12), and
    // the stale view is what reads these.
    it('carries the prayer after it, for the stale view to name', () => {
      const props = buildPrayerActivityProps(payload, now, following);
      expect(props?.followingArabic).toBe(PRAYER_LABELS.maghrib);
      expect(props?.followingTime).toBe(following.nextTime);
    });

    it('leaves the following prayer empty when none resolves, rather than inventing one', () => {
      const props = buildPrayerActivityProps(payload, now, { ...following, nextAtMs: null });
      expect(props?.followingArabic).toBe('');
      expect(props?.followingTime).toBe('');
    });
  });

  it('waits until the live window for the next resolved polar prayer', () => {
    const noon = new Date(
      MIDSUMMER.getFullYear(),
      MIDSUMMER.getMonth(),
      MIDSUMMER.getDate(),
      23,
      30,
    ).getTime();
    const payload = buildPayloadAt(
      KIRUNA,
      settings({ polarCircleResolution: 'unresolved' }),
      noon,
      'Kiruna',
    );
    expect(payload.nextDayKey).toBe('dhuhr');
    expect(buildPrayerActivityProps(payload, noon)).toBeNull();
    expect(buildPrayerActivityProps(payload, payload.nextAtMs! - 60_000)?.nextKey).toBe('dhuhr');
  });
});

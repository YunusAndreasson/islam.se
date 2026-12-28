import { describe, expect, it } from '@jest/globals';

import { formatHijri } from '@/lib/hijri';
import { computePrayerTimes, type LatLng, PRAYER_LABELS } from '@/lib/prayer-times';
import { DEFAULT_SETTINGS, type PrayerSettings } from '@/lib/settings/types';
import { getDisplayZone, setDisplayZone, startOfZoneDay, zonePrayerDate } from '@/lib/zone-time';
import { oracleTimes } from '@/test-utils/prayer-oracle';
import { ARRIVAL_MS } from '@/lib/prayer-summary';
import { buildPayloadAt } from './payload';
import { buildTimeline, MAX_ENTRIES, SPAN_DAYS, SPAN_MS } from './timeline';
import { at, first, last } from '@/test-utils/at';

const STOCKHOLM: LatLng = { latitude: 59.3293, longitude: 18.0686 };
const KIRUNA: LatLng = { latitude: 67.8558, longitude: 20.2253 };
const SPRING_DAY = new Date(2026, 2, 20); // 20 Mar 2026

function settings(overrides: Partial<PrayerSettings> = {}): PrayerSettings {
  return { ...DEFAULT_SETTINGS, ...overrides };
}

describe('buildTimeline', () => {
  // Independent reference times for the day (adhan invoked directly).
  const ref = oracleTimes(STOCKHOLM, SPRING_DAY);
  // Anchor "now" an hour before Fajr so all six of today's prayers are still upcoming.
  const now = ref.fajr.getTime() - 60 * 60 * 1000;
  const entries = buildTimeline(STOCKHOLM, settings(), 'Stockholm', now);

  it('tracks the first day of sunlight without adding Android wakeups', () => {
    const morning = ref.sunrise.getTime();
    const evening = ref.maghrib.getTime();
    const day = entries.filter(e => e.date.getTime() >= morning && e.date.getTime() <= evening);
    expect(day[0]?.props.solar?.hourAngle).toBeLessThan(0);
    expect(day.at(-1)?.props.solar?.hourAngle).toBeGreaterThan(0);
    for (let i = 1; i < day.length; i++) {
      const gap = day[i]!.date.getTime() - day[i - 1]!.date.getTime();
      expect(gap).toBeLessThanOrEqual(50 * 60_000);
    }
    expect(day.filter(e => e.date.getTime() <= morning + 3_600_000).length).toBeGreaterThanOrEqual(4);
    expect(day.every(e => e.props.solar?.altitudes === undefined)).toBe(true);
    const android = buildTimeline(STOCKHOLM, settings(), 'Stockholm', now, false);
    expect(android[0]?.props.solar?.altitudes).toHaveLength(25);
    expect(android.filter(e => e.date.getTime() > morning && e.date.getTime() < ref.dhuhr.getTime())).toHaveLength(0);
  });

  it('matches full recalculation for every intermediate artwork and timer entry', () => {
    for (const { date, props } of entries) {
      if (!props.sample) continue;
      const full = buildPayloadAt(STOCKHOLM, settings(), date.getTime(), 'Stockholm');
      const { altitude, rising, hourAngle, progress } = full.solar!;
      expect(props).toEqual({ ...full, solar: { altitude, rising, hourAngle, progress }, sample: props.sample });
    }
  });

  it('lets the circle omit artwork and countdown samples without missing schedule changes', () => {
    const required = entries.filter(entry => !entry.props.sample);
    expect(required[0]).toBe(entries[0]);
    expect(required.at(-1)).toBe(entries.at(-1));
    // Most artwork samples still fit beside the schedule itself.
    expect(entries.length - required.length).toBeGreaterThan(100);
    for (const [index, entry] of entries.entries()) {
      if (!entry.props.sample) continue;
      const previous = entries[index - 1]!.props;
      for (const key of ['nextAtMs', 'previousAtMs', 'nextIsTomorrow', 'hero', 'rows'] as const) {
        expect(entry.props[key]).toEqual(previous[key]);
      }
    }
    expect(entries.some(entry => entry.props.sample === 'position')).toBe(true);
    expect(entries.some(entry => entry.props.sample === 'sky')).toBe(true);
    expect(entries.some(entry => entry.props.sample === 'seconds')).toBe(true);
  });

  it('shares the zone and Fajr end with native views while keeping Ẓuhr next', () => {
    const during = entries.find(entry => entry.date.getTime() === ref.fajr.getTime() + ARRIVAL_MS);
    expect(during?.props).toMatchObject({
      timeZone: getDisplayZone(), hero: { kind: 'fajrEnd', atMs: ref.sunrise.getTime() }, nextKey: 'dhuhr',
    });
    const sunrise = entries.find(entry => entry.date.getTime() === ref.sunrise.getTime());
    expect(sunrise?.props.hero).toMatchObject({ kind: 'next', title: PRAYER_LABELS.dhuhr });
  });

  it('ends »Dags för« after ten minutes, and marks that as no reason to wake a phone', () => {
    const entry = (t: number) => entries.find(e => e.date.getTime() === t)?.props;
    for (const key of ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const) {
      const start = ref[key].getTime();
      expect(entry(start)).toMatchObject({ hero: { kind: 'arrived', title: PRAYER_LABELS[key] } });
      expect(entry(start)?.settles).toBeUndefined();
      expect(entry(start + ARRIVAL_MS)).toMatchObject({ settles: true });
      expect(entry(start + ARRIVAL_MS)?.hero?.kind).not.toBe('arrived');
    }
    // Artwork samples copied from such an entry are ordinary ones.
    expect(entries.some(e => e.props.sample && e.props.settles)).toBe(false);
    // Built two minutes into a prayer, the line still has to end on time.
    const late = buildTimeline(STOCKHOLM, settings(), 'Stockholm', ref.asr.getTime() + 2 * 60_000, false);
    expect(late[0]?.props.hero?.kind).toBe('arrived');
    expect(late[1]).toMatchObject({ date: new Date(ref.asr.getTime() + ARRIVAL_MS), props: { settles: true } });
  });

  it('keeps cosmetic entries clear of every real change', () => {
    for (const [coords, start] of [[STOCKHOLM, now], [KIRUNA, Date.parse('2026-06-02T00:01:00+02:00')]] as const) {
      const all = buildTimeline(coords, settings(), 'x', start);
      const real = all.filter(e => !e.props.sample).map(e => e.date.getTime());
      for (const e of all) {
        const least = e.props.sample === 'seconds' ? 30_000 : 5 * 60_000;
        if (e.props.sample) expect(Math.min(...real.map(t => Math.abs(t - e.date.getTime())))).toBeGreaterThanOrEqual(least);
      }
    }
  });

  it('switches to seconds only for the last minute of the countdown shown', () => {
    const target = ref.fajr.getTime();
    const current = (t: number) => entries.filter(e => e.date.getTime() <= t).at(-1)?.props;
    expect(current(target - 60_001)?.showSeconds).toBeFalsy();
    expect(current(target - 60_000)?.showSeconds).toBe(true);
    expect(current(target - 1)?.showSeconds).toBe(true);
    expect(current(target)?.showSeconds).toBeFalsy();
    // The end of Fajr is the one deadline of the day. It gets its seconds too.
    expect(current(ref.sunrise.getTime() - 60_001)?.showSeconds).toBeFalsy();
    expect(current(ref.sunrise.getTime() - 1)?.showSeconds).toBe(true);
    expect(buildTimeline(STOCKHOLM, settings(), 'Stockholm', target - 10_000)[0]?.props.showSeconds).toBe(true);
    expect(buildTimeline(STOCKHOLM, settings(), 'Stockholm', now, false)
      .some(e => e.date.getTime() === target - 60_000)).toBe(false);
  });

  it('advances after a prayer from yesterday’s calculation day', () => {
    const coords = { latitude: 67.86, longitude: 20.23 };
    const afterMidnight = Date.parse('2026-06-02T00:01:00+02:00');
    const timeline = buildTimeline(coords, settings(), 'Kiruna', afterMidnight);
    const firstEntry = first(timeline, 'timeline');
    const afterMaghrib = timeline.find(
      (entry) => entry.date.getTime() === firstEntry.props.nextAtMs,
    );

    expect(firstEntry.props.nextKey).toBe('maghrib');
    expect(afterMaghrib?.props.nextKey).toBe('isha');
    expect(afterMaghrib?.props.rows.find(row => row.isNext)?.time).toBe(afterMaghrib?.props.nextTime);
  });

  it.each([true, false])('advances at tomorrow’s early Fajr just before expiry (solar updates %s)', solar => {
    const start = Date.parse('2026-06-07T23:59:30+02:00');
    const adjusted = settings({ adjustments: { ...DEFAULT_SETTINGS.adjustments, fajr: -60 } });
    const fajr = computePrayerTimes(KIRUNA, new Date(2026, 5, 13), adjusted).fajr.getTime();
    expect(fajr).toBeLessThan(start + SPAN_MS);
    const timeline = buildTimeline(KIRUNA, adjusted, 'Kiruna', start, solar);
    expect(timeline.some(entry => entry.date.getTime() === fajr)).toBe(true);
  });

  it('starts at now and is sorted ascending within the span', () => {
    expect(entries.length).toBeGreaterThanOrEqual(2);
    expect(entries.length).toBeLessThanOrEqual(MAX_ENTRIES);
    expect(first(entries, 'entries').date.getTime()).toBe(now);
    for (let i = 1; i < entries.length; i++) {
      expect(at(entries, i, 'entries').date.getTime()).toBeGreaterThan(
        at(entries, i - 1, 'entries').date.getTime(),
      );
      expect(at(entries, i, 'entries').date.getTime()).toBeLessThanOrEqual(now + SPAN_MS);
    }
  });

  it('advances at the exact prayer boundary and marks the current prayer', () => {
    const atDhuhr = entries.find((e) => e.date.getTime() === ref.dhuhr.getTime());
    expect(atDhuhr).toBeDefined();
    expect(atDhuhr?.props.nextArabic).toBe(PRAYER_LABELS.asr);
    expect(atDhuhr?.props.rows.filter(row => row.isCurrent).map(row => row.key)).toEqual(['dhuhr']);
  });

  it('the first entry points at the imminent prayer (Fajr)', () => {
    expect(first(entries, 'entries').props.nextArabic).toBe(PRAYER_LABELS.fajr);
    expect(first(entries, 'entries').props.nextIsTomorrow).toBe(false);
  });

  it('the post-Isha boundary rolls the widget over to tomorrow', () => {
    const atIsha = entries.find((e) => e.date.getTime() === ref.isha.getTime());
    expect(atIsha).toBeDefined();
    expect(atIsha?.props.nextIsTomorrow).toBe(true);
    expect(atIsha?.props.nextArabic).toBe(PRAYER_LABELS.fajr);
  });

  it('rebuilds the payload at every midnight, not just at prayers', () => {
    // THE BUG THIS PINS: the only entry covering 00:00 → Fajr used to be the one built
    // just after YESTERDAY's Isha, and a WidgetKit entry is frozen data. So for the
    // three-odd hours after midnight the medium widget listed yesterday's schedule
    // under yesterday's Gregorian/Hijri footer, and the hero still said "I MORGON"
    // about a Fajr that had become today's.
    const midnight = startOfZoneDay(now) + 24 * 60 * 60 * 1000;
    const entry = entries.find((e) => e.date.getTime() === midnight);
    expect(entry).toBeDefined();
    // Its date line is the NEW day, and Fajr is today's — not tomorrow's.
    expect(entry?.props.hijri).toBe(formatHijri(zonePrayerDate(midnight), 0));
    expect(entry?.props.hero?.label).toBeUndefined();
    expect(entry?.props.nextIsTomorrow).toBe(false);
    expect(entry?.props.nextArabic).toBe(PRAYER_LABELS.fajr);
    // And the schedule column is the new day's: its Fajr row matches the hero.
    expect(entry?.props.rows.find((r) => r.key === 'fajr')?.time).toBe(entry?.props.nextTime);
  });

  it('changes to Sunday when Santiago jumps from 23:59 straight to 01:00', () => {
    const original = getDisplayZone();
    setDisplayZone('America/Santiago');
    try {
      const start = Date.parse('2026-09-06T04:00:00Z');
      const timeline = buildTimeline({ latitude: -33.45, longitude: -70.67 }, settings(), 'Santiago', start - 86_400_000);
      const entry = timeline.find((entry) => entry.date.getTime() === start);
      expect(entry?.props).toMatchObject({
        hijri: formatHijri(new Date(2026, 8, 6), 0),
        nextIsTomorrow: false,
        nextTime: '06:31',
      });
    } finally {
      setDisplayZone(original);
    }
  });

  it('covers the full span so an unopened app cannot strand a stale widget', () => {
    // expo-widgets' provider uses .atEnd: past the last entry WidgetKit asks for a new
    // timeline and gets the same stored one back, because only the app can produce a
    // fresh one. A short horizon therefore froze the widget on an already-passed prayer
    // after a day and a half away. Assert the last entry really reaches near the span.
    const lastAt = last(entries, 'entries').date.getTime();
    expect(SPAN_DAYS).toBeGreaterThanOrEqual(7);
    expect(lastAt).toBeGreaterThan(now + SPAN_MS - 24 * 60 * 60 * 1000);
    // Every day in the span contributes its midnight + prayers, and it still fits.
    expect(entries.length).toBeGreaterThanOrEqual(SPAN_DAYS * 6);
    expect(entries.length).toBeLessThanOrEqual(MAX_ENTRIES);
  });

  it('stays small enough for the shared store the extension parses', () => {
    // The whole timeline is written to the app group's UserDefaults and re-read by the
    // WidgetKit extension, which runs under a hard ~30 MB memory limit and parses this
    // on every render. Count UTF-8 bytes including Swedish and Arabic diacritics.
    expect(Buffer.byteLength(JSON.stringify(entries))).toBeLessThan(256 * 1024);
  });

  it('expires into a themed placeholder instead of freezing on the final prayer', () => {
    const expired = last(entries, 'entries');
    expect(expired.date.getTime()).toBe(now + SPAN_MS);
    expect(expired.props.rows).toEqual([]);
    expect(expired.props.nextAtMs).toBeNull();
    expect(expired.props.nextArabic).toBe('');
    expect(expired.props.nextTime).toBe('–');
    expect(expired.props.nextIsTomorrow).toBe(false);
    const dark = buildTimeline(STOCKHOLM, settings({ theme: 'dark' }), 'Stockholm', now);
    expect(last(dark, 'dark entries').props.theme).toBe('dark');
    expect(entries.slice(0, -1).every(entry => entry.props.rows.length === 6)).toBe(true);
  });

  it('is deterministic for a fixed (coords, settings, label, now)', () => {
    // WidgetKit re-pushes happen on every foreground; an unstable timeline would
    // thrash the widget. Same inputs must produce byte-identical entries.
    const again = buildTimeline(STOCKHOLM, settings(), 'Stockholm', now);
    expect(again).toEqual(entries);
  });

  it('only schedules boundaries that are still in the future', () => {
    // From midday, this morning's Fajr/sunrise are already past — their boundaries
    // must be dropped, so the first real boundary after `now` is Ẓuhr+1s.
    const midday = ref.dhuhr.getTime() - 30 * 60 * 1000; // 30 min before Ẓuhr
    const fromMidday = buildTimeline(STOCKHOLM, settings(), 'Stockholm', midday);
    expect(first(fromMidday, 'fromMidday entries').date.getTime()).toBe(midday);
    expect(fromMidday.every((e) => e.date.getTime() >= midday)).toBe(true);
    // No entry corresponds to a prayer that already happened this morning.
    expect(fromMidday.some((e) => e.date.getTime() === ref.fajr.getTime())).toBe(false);
  });

  it('defaults `now` to the current time when omitted', () => {
    // The production callers (WidgetSync) omit `now`; exercise that default path.
    // Stockholm is below the Arctic Circle, so today's prayers are always computable.
    const live = buildTimeline(STOCKHOLM, settings(), 'Stockholm');
    expect(live.length).toBeGreaterThanOrEqual(2);
    expect(first(live, 'live entries').props.location).toBe('Stockholm');
  });

  it('skips unresolved polar slots instead of scheduling Invalid Dates', () => {
    // Midnight sun at Kiruna with the 'unresolved' rule: sunrise/sunset/Fajr/Isha are
    // Invalid Dates and must never become timeline boundaries (a NaN date would crash
    // WidgetKit). The timeline still holds at least the `now` entry plus Ẓuhr/ʿAṣr.
    const polar = settings({ polarCircleResolution: 'unresolved' });
    const midsummerNow = new Date(2026, 5, 21, 6, 0, 0).getTime();
    const polarEntries = buildTimeline(KIRUNA, polar, 'Kiruna', midsummerNow);
    expect(polarEntries.length).toBeGreaterThanOrEqual(1);
    expect(polarEntries.every((e) => Number.isFinite(e.date.getTime()))).toBe(true);
  });
});

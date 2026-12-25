import { createRef, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Dimensions, Platform, Pressable, ScrollView, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { GestureDetector } from 'react-native-gesture-handler';

import {
  computeNightTimes,
  NIGHT_LABELS,
  NIGHT_ORDER,
  NIGHT_SWEDISH_NAMES,
} from '@/lib/night-times';
import { makeTimelineWarp } from '@/lib/timeline-warp';
import * as alarms from '@/lib/fajr-alarm';
import * as prayerTimes from '@/lib/prayer-times';
import { computePrayerTimes, PRAYER_LABELS, PRAYER_ORDER } from '@/lib/prayer-times';
import { DEFAULT_SETTINGS } from '@/lib/settings/types';
import { MAX_DAY_OFFSET, type SolarClock } from '@/lib/solar/useSolarClock';
import { startOfZoneDay, zonePrayerDate } from '@/lib/zone-time';
import { type PrayerDockHandle, PrayerDock } from './PrayerDock';
import type { DayMark } from './SolarTimeline';
import { resolveToggle, schedulePull } from './dock-gesture';
import { PRAYER_COLORS, PRAYER_TEXT_COLORS } from '@/lib/solar/palette';
import { animatedStyle, crossToJs, nextFrame } from '@/test-utils/animated';
import { first, last } from '@/test-utils/at';
import { allOfType, oneOfType } from '@/test-utils/rendered';
import { dockMetrics } from './dock-metrics';

beforeEach(() => {
  Dimensions.set({ window: { width: 411, height: 914, scale: 2.625, fontScale: 1 }, screen: { width: 411, height: 914, scale: 2.625, fontScale: 1 } });
});

const STOCKHOLM = { latitude: 59.3293, longitude: 18.0686 };
// What PrayerDock assumes a schedule block is worth before it has measured a real one (its
// SCHEDULE_FALLBACK, night group off). Duplicated rather than exported: the constant is an
// internal guess, and a test that imported it would agree with the component by construction.
const SCHEDULE_FALLBACK_HEIGHT = Platform.OS === 'android' ? 360 : 336;
const NOW = Date.UTC(2026, 7, 1, 12, 0, 0);

function dockProps(clockOverrides: Partial<SolarClock> = {}) {
  const dayStart = startOfZoneDay(NOW);
  const times = computePrayerTimes(STOCKHOLM, new Date(NOW), DEFAULT_SETTINGS);
  const marks: DayMark[] = PRAYER_ORDER.map((key, i) => ({ key, fraction: i / PRAYER_ORDER.length }));
  return {
    onPrayer: jest.fn(),
    onStepPrayer: jest.fn(),
    clock: {
      now: NOW,
      mode: 'live' as const,
      fraction: 0.5,
      dayStart,
      dayLength: 24 * 3_600_000,
      // Viewing today, by default. `todayStart === dayStart` is what dayOffset 0 means;
      // the day-navigation tests below override both together.
      todayStart: dayStart,
      dayOffset: 0,
      setFraction: jest.fn(),
      previewInstant: jest.fn(),
      stepDay: jest.fn(),
      goToDay: jest.fn(),
      reset: jest.fn(),
      flush: jest.fn(),
      ...clockOverrides,
    },
    times,
    marks,
    next: { key: 'asr' as const, at: NOW + 3_600_000, nextDay: false },
    locationLabel: 'Stockholm',
    coords: STOCKHOLM,
    settings: DEFAULT_SETTINGS,
  };
}

/** Opens or closes the dock, the way assistive tech does. */
const toggleDock = () => fireEvent(screen.getByTestId('prayer-dock-toggle'), 'accessibilityTap');
async function renderOpen(dock: ReactElement) {
  const view = await render(dock);
  await toggleDock();
  return view;
}

describe('PrayerDock schedule reveal', () => {
  it('reserves a compact grip without shifting the summary or scrubber in preview', async () => {
    const metrics = dockMetrics(1);
    expect(metrics.handle).toBe(28);
    expect(metrics.collapsed).toBe(132);
    const props = dockProps();
    const view = await render(<PrayerDock {...props} />);
    for (const mode of ['live', 'scrub'] as const) {
      await view.rerender(<PrayerDock {...props} clock={{ ...props.clock, mode }} />);
      const viewport = StyleSheet.flatten(screen.getByTestId('dock-schedule-viewport').props.style);
      expect(viewport.top).toBe(metrics.handle);
      expect(viewport.bottom).toBe(metrics.collapsed - metrics.handle);
      expect(screen.getByTestId('prayer-dock-grip')).toBeTruthy();
    }
    expect(screen.getByText('Förhandsvisning')).toBeTruthy();
    expect(dockMetrics(2).handle).toBeGreaterThan(metrics.handle);
  });

  it('shows a plain grip and keeps prayer navigation available to screen readers', async () => {
    const props = dockProps();
    await render(<PrayerDock {...props} />);
    expect(screen.getByTestId('prayer-dock-grip')).toBeTruthy();
    expect(screen.queryByText('Alla tider')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Föregående bön' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Nästa bön' })).toBeNull();
    const prayer = within(screen.getByTestId('dock-summary')).getByText(PRAYER_LABELS.asr);
    for (const actionName of ['previousPrayer', 'nextPrayer']) {
      await fireEvent(prayer, 'accessibilityAction', { nativeEvent: { actionName } });
    }
    expect(props.onStepPrayer.mock.calls).toEqual([[-1], [1]]);
    await fireEvent(screen.getByTestId('prayer-dock-toggle'), 'accessibilityTap');
    expect(screen.getByTestId('prayer-dock-grip')).toBeTruthy();
    expect(screen.queryByText('Dölj tider')).toBeNull();
  });

  it('keeps the same summary and preview controls when opening and closing', async () => {
    await render(<PrayerDock {...dockProps({ mode: 'scrub' })} />);
    const summary = screen.getByTestId('dock-summary');
    for (let i = 0; i < 3; i++) {
      await toggleDock();
      expect(screen.getByTestId('dock-summary')).toBe(summary);
      expect(within(summary).getByText(PRAYER_LABELS.asr)).toBeTruthy();
      expect(within(summary).getByText('Stockholm')).toBeTruthy();
      expect(within(summary).getByTestId('prayer-preview-time').props.children).toBe('14:00');
      expect(within(summary).getByLabelText('Återgå till nu')).toBeTruthy();
    }
  });

  it('formats the schedule once across repeated opens, closes and scrubs', async () => {
    const props = dockProps();
    const format = jest.spyOn(prayerTimes, 'formatTime');
    try {
      const { rerender } = await render(<PrayerDock {...props} />);
      format.mockClear();
      for (let i = 1; i <= 12; i++) {
        const clock = { ...props.clock, now: NOW + i * 60_000, mode: 'scrub' as const };
        await rerender(<PrayerDock {...props} clock={clock} />);
        await toggleDock();
      }
      const dates = PRAYER_ORDER.map(key => props.times[key]);
      expect(format.mock.calls.filter(([date]) => dates.some(d => d === date))).toHaveLength(0);
    } finally {
      format.mockRestore();
    }
  });

  it('keeps the calendar outside the scrolling rows and reserves its measured height', async () => {
    await renderOpen(<PrayerDock {...dockProps()} />);
    const scroll = screen.getByTestId('dock-schedule-scroll');
    expect(within(scroll).queryByTestId('prayer-dock-date')).toBeNull();
    expect(within(screen.getByTestId('dock-calendar-header')).getByTestId('prayer-dock-date')).toBeTruthy();
    const before = StyleSheet.flatten(scroll.props.style).maxHeight;
    await fireEvent(screen.getByTestId('dock-calendar-header'), 'layout', {
      nativeEvent: { layout: { height: 104 } },
    });
    expect(StyleSheet.flatten(screen.getByTestId('dock-schedule-scroll').props.style).maxHeight).toBe(before - 40);
  });

  it('stays collapsed by default', async () => {
    await render(<PrayerDock {...dockProps()} />);
    expect(screen.getByLabelText('Visa alla bönetider')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Fajr / })).toBeNull();
  });

  it('shows the day when it is opened', async () => {
    await renderOpen(<PrayerDock {...dockProps()} />);
    expect(screen.getByLabelText('Dölj bönetider')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Fajr / })).toBeTruthy();
  });

  // THE BUG THIS PINS: the wrapper around a row carries nothing but pointer and accessibility
  // props, so Android gave it a native view while the dock was closed and took it away when it
  // opened. React Native lost track of it on the way, and the app crashed when the rows left.
  it('keeps a native view behind every row, open or closing', async () => {
    const wrappers = () => screen.container
      .queryAll((node) => node.props.testID === 'dock-row-name')
      .map((name) => {
        let node = name.parent;
        while (node && !('importantForAccessibility' in node.props)) node = node.parent;
        return node?.props.collapsable;
      });
    await renderOpen(<PrayerDock {...dockProps()} />);
    expect(wrappers()).toEqual(PRAYER_ORDER.map(() => false));
    await toggleDock();
    expect(wrappers().every((collapsable) => collapsable === false)).toBe(true);
  });

  it('closes again from the same handle', async () => {
    await renderOpen(<PrayerDock {...dockProps()} />);
    expect(screen.getByLabelText('Dölj bönetider')).toBeTruthy();
    await toggleDock();
    expect(screen.getByLabelText('Visa alla bönetider')).toBeTruthy();
  });
});

// THE BUG THIS GUARDS: bonetider strips status qualifiers off the location label for the
// dock ("Stockholm (standard)" → "Stockholm"). When no location has been resolved at all
// — permission denied, no manual city — the resolved place IS the Stockholm fallback, so
// the dock read a bare, confident "Stockholm" to a user standing in Malmö, with times
// ~20 minutes wrong and nothing on the map admitting it. The dock must never name a city
// the user did not choose; it offers to pick one instead.
describe('PrayerDock location fallback', () => {
  const PICK_LABEL = 'Välj ort. Tiderna gäller Stockholm.';

  it('names the place when the location is real', async () => {
    await render(<PrayerDock {...dockProps()} locationIsFallback={false} />);
    expect(screen.getByText('Stockholm')).toBeTruthy();
    expect(screen.queryByLabelText(PICK_LABEL)).toBeNull();
  });

  it('qualifies a saved fix until GPS confirms it', async () => {
    await render(<PrayerDock {...dockProps()} locationIsCached />);
    expect(screen.getByText('Stockholm · senast känd plats')).toBeTruthy();
  });

  it('names the default and offers to pick a place', async () => {
    await render(<PrayerDock {...dockProps()} locationIsFallback />);
    expect(screen.getByLabelText(PICK_LABEL)).toBeTruthy();
    expect(screen.getByText('Stockholm (standard) · Välj ort')).toBeTruthy();
    expect(screen.queryByText('Stockholm')).toBeNull();
  });

  it('routes to the city picker when the offer is tapped', async () => {
    await render(<PrayerDock {...dockProps()} locationIsFallback />);
    await fireEvent.press(screen.getByLabelText(PICK_LABEL));
    // `from` names the dock for byt-plats' Location Set event, and carries nothing else.
    expect(router.navigate).toHaveBeenCalledWith({
      pathname: '/(settings)/byt-plats',
      params: { from: 'dock' },
    });
  });

  // A reader who chose a town and then flew somewhere else has Stockholm's times printed on
  // another country's clock, and nothing on the card used to say so.
  it('asks a reader whose clock is not the town\'s whether they are travelling', async () => {
    const view = await render(<PrayerDock {...dockProps()} awayFromTown />);
    const link = screen.getByRole('button', { name: /^Är du på resa\? Tiderna gäller Stockholm/ });
    expect(screen.getByText('Stockholm · Är du på resa?')).toBeTruthy();
    await fireEvent.press(link);
    expect(router.navigate).toHaveBeenCalledWith({ pathname: '/(settings)/byt-plats', params: { from: 'dock' } });

    await view.rerender(<PrayerDock {...dockProps()} />);
    expect(screen.queryByText(/Är du på resa/)).toBeNull();
    expect(screen.getByText('Stockholm')).toBeTruthy();
  });

  it('offers the pick in the expanded hero too', async () => {
    await renderOpen(<PrayerDock {...dockProps()} locationIsFallback />);
    expect(screen.getByLabelText(PICK_LABEL)).toBeTruthy();
  });
});


// Day navigation from the dock. The clock owns the arithmetic (useSolarClock.test.ts pins
// that); what is guarded here is the surface — that the controls live with the calendar,
// that they say the right thing about a day that is not today, and that they call the
// clock rather than reimplementing it.
describe('PrayerDock day navigation', () => {
  const scrubbed = { mode: 'scrub' as const };

  it('shows the selected time beside return, matching the timeline spoken time', async () => {
    const props = dockProps(scrubbed);
    await render(<PrayerDock {...props} />);
    expect(screen.getByText('Förhandsvisning')).toBeTruthy();
    expect(screen.getByTestId('prayer-preview-time').props.children).toBe('14:00');
    expect(screen.getByRole('adjustable').props.accessibilityValue.text).toBe('14:00');
    await fireEvent.press(screen.getByLabelText('Återgå till nu'));
    expect(props.clock.reset).toHaveBeenCalledTimes(1);
  });

  // Tapping Shurūq used to light up Ẓuhr's row, two rows below the finger.
  it('gives the tapped Shurūq the ground, and calls neither it nor Ẓuhr the next prayer', async () => {
    const props = dockProps();
    const sunrise = props.times.sunrise.getTime();
    await renderOpen(<PrayerDock {...props} clock={{ ...props.clock, mode: 'scrub', now: sunrise }} />);
    const ground = (name: RegExp) => StyleSheet.flatten(screen.getByRole('button', { name }).props.style).backgroundColor;
    expect(ground(/^Shurūq /)).toBeTruthy();
    expect(ground(/^Ẓuhr /)).toBeFalsy();
    expect(screen.queryByRole('button', { name: /nästa bön/ })).toBeNull();
  });

  it('marks the real hour on the slider while another hour of today is on view', async () => {
    const props = dockProps(scrubbed);
    const layout = () => fireEvent(screen.getByRole('adjustable'), 'layout', { nativeEvent: { layout: { width: 360, height: 48 } } });
    const view = await render(<PrayerDock {...props} />);
    await layout();
    expect(screen.getByTestId('timeline-now', { includeHiddenElements: true })).toBeTruthy();
    // Another day has no »nu«, and live the thumb is on it.
    await view.rerender(<PrayerDock {...props} clock={{ ...props.clock, dayOffset: 1 }} />);
    expect(screen.queryByTestId('timeline-now', { includeHiddenElements: true })).toBeNull();
    await view.rerender(<PrayerDock {...dockProps()} />);
    expect(screen.queryByTestId('timeline-now', { includeHiddenElements: true })).toBeNull();
  });

  it('names sunrise when the preview lands on the end of Fajr', async () => {
    const props = dockProps(scrubbed);
    const sunrise = props.times.sunrise;
    await render(<PrayerDock {...props} clock={{ ...props.clock, now: sunrise.getTime() }} />);
    expect(screen.getByRole('adjustable').props.accessibilityValue.text)
      .toBe('Soluppgång, ' + prayerTimes.formatTime(sunrise));
  });

  it('keeps the preview time out of live mode', async () => {
    await render(<PrayerDock {...dockProps()} />);
    expect(screen.queryByTestId('prayer-preview-time')).toBeNull();
  });

  it('keeps day buttons out of the collapsed scrubber', async () => {
    await render(<PrayerDock {...dockProps()} />);
    expect(screen.queryByRole('button', { name: 'Nästa dag' })).toBeNull();
    expect(screen.getByRole('adjustable', { name: 'Dagens tidslinje' })).toBeTruthy();
  });

  it('writes each prayer NAME in its own hue, and the night rows in plain ink', async () => {
    // The removed prayer glyphs were tinted in each prayer's line colour, and that tint was
    // the list's only link to the map lines, the pills and the timeline pips. The link now
    // lives on the name itself, the way a line's pill on the map already wrote it (a dot
    // beside the time was the first attempt and lasted a day). Two things are pinned here:
    // the TEXT table, never the raw line colours (those fail contrast as small text — see
    // lib/solar/palette), and the night landmarks staying uncoloured, since they have no
    // line to point at.
    await renderOpen(<PrayerDock {...dockProps()} settings={{ ...DEFAULT_SETTINGS, showNightTimes: true }} />);
    for (const key of PRAYER_ORDER) {
      const row = screen.getByLabelText(new RegExp(`^${PRAYER_LABELS[key]} `));
      const name = within(row).getByTestId('dock-row-name');
      const { color } = StyleSheet.flatten(name.props.style) as { color?: string };
      expect({ prayer: key, color }).toEqual({
        prayer: key,
        color: expect.stringMatching(
          new RegExp(`^(${PRAYER_TEXT_COLORS[key].light}|${PRAYER_TEXT_COLORS[key].dark})$`, 'i'),
        ),
      });
      // The line colour is for the map and the pip. If it ever reaches the name, contrast on
      // the dock's sunlit card goes with it. Isha is the table's documented exception — its
      // Prussian indigo was already legible as text, so in LIGHT the two are the same hex
      // (palette.ts); every other prayer must differ from its line.
      if (key !== 'isha') {
        expect([PRAYER_COLORS[key].light, PRAYER_COLORS[key].dark]).not.toContain(color);
      }
    }
    const nightRow = screen.getByLabelText(new RegExp(`^${NIGHT_SWEDISH_NAMES[first(NIGHT_ORDER)]} `));
    const { color: nightColor } = StyleSheet.flatten(
      within(nightRow).getByTestId('dock-row-name').props.style,
    ) as { color?: string };
    expect(screen.getByText('Natten')).toBeTruthy();
    expect(Object.values(PRAYER_TEXT_COLORS).flatMap((c) => [c.light, c.dark])).not.toContain(
      nightColor,
    );
  });

  it('keeps the 00 and 24 hour labels inside the track, not hanging past its ends', async () => {
    // Centred on their hour, the two end labels overhung the track by half their width and
    // sat ~9.5 dp from the card's rounded edge while the rest of the dock keeps 16. They now
    // align inward, flush with the track's ends; the inner hours still centre on theirs.
    await render(<PrayerDock {...dockProps()} />);
    await fireEvent(screen.getByRole('adjustable', { name: 'Dagens tidslinje' }), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 48 } },
    });
    const tick = (label: string) =>
      StyleSheet.flatten(screen.getByText(label, { includeHiddenElements: true }).props.style) as {
        start?: number;
        end?: number;
        marginStart?: number;
        textAlign?: string;
      };
    expect(tick('00')).toMatchObject({ start: 0, marginStart: 0, width: 'auto' });
    expect(tick('24')).toMatchObject({ end: 0, marginStart: 0, width: 'auto' });
    expect(tick('24').start).toBeUndefined();
    expect(tick('12').textAlign).toBe('center');
  });

  it('offers both chevrons alongside the calendar when expanded', async () => {
    await renderOpen(<PrayerDock {...dockProps()} />);
    expect(screen.getByRole('button', { name: 'Föregående dag' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Nästa dag' })).toBeTruthy();
  });

  it('steps the clock by exactly one day in each direction', async () => {
    const props = dockProps();
    await renderOpen(<PrayerDock {...props} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Nästa dag' }));
    expect(props.clock.stepDay).toHaveBeenCalledWith(1);

    await fireEvent.press(screen.getByRole('button', { name: 'Föregående dag' }));
    expect(props.clock.stepDay).toHaveBeenCalledWith(-1);
  });

  // The limit is visible before it is reached, and only the chevron that would cross it
  // goes inert — a stepper that disabled both at one rail would strand the user there.
  it.each([
    [MAX_DAY_OFFSET, 'Nästa dag', 'Föregående dag'],
    [-MAX_DAY_OFFSET, 'Föregående dag', 'Nästa dag'],
  ])('disables only the outward chevron at offset %s', async (dayOffset, blocked, open) => {
    await renderOpen(<PrayerDock {...dockProps({ dayOffset, ...scrubbed })} />);
    expect(screen.getByRole('button', { name: blocked }).props.accessibilityState.disabled).toBe(
      true,
    );
    expect(screen.getByRole('button', { name: open }).props.accessibilityState.disabled).toBe(
      false,
    );
  });

  // The single aside slot carries three different promises. On today it restores the TIME;
  // on another day the bigger fact is the date, so it restores the DAY.
  it('promises "Nu" on today and "I dag" elsewhere', async () => {
    await render(<PrayerDock {...dockProps(scrubbed)} />);
    expect(screen.getByLabelText('Återgå till nu')).toBeTruthy();

    await render(<PrayerDock {...dockProps({ ...scrubbed, dayOffset: 3 })} />);
    expect(screen.getByLabelText('Återgå till i dag')).toBeTruthy();
  });

  it('names the occurrence day beside the prayer, omitting today', async () => {
    await render(<PrayerDock {...dockProps()} />);
    expect(screen.queryByText('i dag')).toBeNull(); // today needs no label

    const tomorrow = NOW + 86_400_000;
    const props = dockProps({ ...scrubbed, dayOffset: 1, now: tomorrow, dayStart: startOfZoneDay(tomorrow) });
    await render(<PrayerDock {...props} next={{ key: 'asr', at: tomorrow + 3_600_000, nextDay: false }} />);
    expect(screen.getByText('i morgon')).toBeTruthy();
  });

  it.each([[390, 1], [320, 1.3], [320, 2]])(
    'keeps tomorrow beside Fajr and weather outside the heading at width %i and text scale %s',
    async (width, fontScale) => {
      const window = { width, height: 640, scale: 2, fontScale };
      Dimensions.set({ window, screen: window });
      const props = dockProps();
      const at = () => ({ temperature: -13, icon: 'snow' as const, condition: 'Snöfall', code: 26 });
      await render(<PrayerDock {...props} locationLabel="Örnsköldsvik"
        next={{ key: 'fajr', at: props.clock.dayStart + props.clock.dayLength + 5 * 3_600_000, nextDay: true }}
        forecast={{ at, journey: at, days: [], created: NOW, start: NOW }} />);
      const summary = within(screen.getByTestId('dock-summary'));
      const heading = within(summary.getByTestId('dock-prayer-heading'));
      expect(heading.getByText('Fajr')).toBeTruthy();
      expect(heading.getByText('i morgon')).toBeTruthy();
      expect(heading.queryByText('−13°')).toBeNull();
      expect(summary.getAllByText('i morgon')).toHaveLength(1);
      expect(summary.getByText('−13°')).toBeTruthy();
      expect(summary.getByText('Örnsköldsvik')).toBeTruthy();
      expect(summary.getByText('05:00')).toBeTruthy();
    },
  );

  it('displays one unambiguous date after Isha on a future day', async () => {
    const evening = NOW + 2 * 86_400_000 + 8 * 3_600_000;
    const props = dockProps({ ...scrubbed, now: evening, dayStart: startOfZoneDay(evening), dayOffset: 2 });
    await render(<PrayerDock {...props} next={{ key: 'fajr', at: evening + 6 * 3_600_000, nextDay: true }} />);
    expect(screen.getByText('om 3 dagar')).toBeTruthy();
    expect(screen.getByRole('adjustable').props.accessibilityValue.text).toBe('i övermorgon 22:00');
    expect(screen.queryByText('i övermorgon')).toBeNull();
  });

  it('dates high-latitude prayers by their instant, regardless of timetable membership', async () => {
    const props = dockProps();
    const midnight = props.clock.dayStart + props.clock.dayLength;
    const { rerender } = await render(<PrayerDock {...props}
      next={{ key: 'fajr', at: midnight - 60_000, nextDay: true }} />);
    expect(screen.queryByText('i morgon')).toBeNull();
    await rerender(<PrayerDock {...props} next={{ key: 'isha', at: midnight, nextDay: false }} />);
    expect(screen.getByText('i morgon')).toBeTruthy();
  });

  it.each([
    [3_600_000, 'om 1 tim'], [60_000, 'om 1 min'], [59_999, 'om mindre än 1 min'],
    [1, 'om mindre än 1 min'], [0, 'nu'],
  ] as const)('announces the remaining time at %i ms', async (ms, label) => {
    await render(<PrayerDock {...dockProps()} next={{ key: 'asr', at: NOW + ms, nextDay: false }} />);
    const summary = within(screen.getByTestId('dock-summary'));
    expect(summary.getByLabelText(label)).toBeTruthy();
    if (ms > 0) expect(summary.queryByText('nu')).toBeNull();
  });

  // THE DEAD END THIS GUARDS. Layer A rendered `next ? aside : null`, so with no next
  // prayer the collapsed dock had NO way back to now. That needed a scrub past Ishaʾ plus
  // an unresolvable next-day Fajr — until day navigation made one step onto a polar-winter
  // day enough to reach it routinely.
  it('still offers the way back when there is no next prayer at all', async () => {
    await render(<PrayerDock {...dockProps({ ...scrubbed, dayOffset: 4 })} next={null} />);
    expect(screen.getByLabelText('Återgå till i dag')).toBeTruthy();
    expect(screen.getByText('Inga fler böner')).toBeTruthy();
  });

  it('shows the empty state for today', async () => {
    await render(<PrayerDock {...dockProps()} next={null} />);
    expect(screen.getByText('Inga fler böner')).toBeTruthy();
  });

  it('speaks BOTH dates from the date crown, in printed order', async () => {
    // THE BUG THIS GUARDS: the crown's label named only the Gregorian date, so a screen
    // reader user heard "Lördag 1 augusti. Välj dag." and never once heard which Hijri day
    // they were on. The label follows the printed order: the Swedish date is the headline
    // (the stepper and calendar move through civil days), the Hijri date the line under it.
    await renderOpen(<PrayerDock {...dockProps()} />);

    // Both printed lines, in printed order (the action is the hint), asserted whole, so a
    // regression names the exact string that changed instead of "expected true".
    expect(screen.getByRole('button', { name: /1448$/ }).props.accessibilityLabel).toBe(
      'Lördag 1 augusti, 18 Ṣafar 1448',
    );
    // …and both halves really are on screen, so the label stays a reading of the crown
    // rather than a sentence that drifted away from it.
    expect(screen.getByText('18 Ṣafar 1448')).toBeTruthy();
    expect(screen.getByText('Lördag 1 augusti')).toBeTruthy();
  });

  // The date crown is the other half of the navigation the plan called for: chevrons for
  // nearby days, a calendar for distant ones.
  it('opens the calendar from the date header and jumps through the clock', async () => {
    const props = dockProps();
    await renderOpen(<PrayerDock {...props} />);

    await fireEvent.press(screen.getByRole('button', { name: /1448$/ }));
    // The 15th of the viewed month, whatever month that is.
    await fireEvent.press(screen.getByRole('button', { name: /^15 / }));

    expect(props.clock.goToDay).toHaveBeenCalledTimes(1);
    // It hands over an instant inside the chosen day; the clock resolves which day that is.
    const goToDayCalls = (props.clock.goToDay as jest.Mock).mock.calls;
    expect(typeof first(first(goToDayCalls, 'goToDay calls'), 'goToDay arg')).toBe('number');
  });

  it('reveals the timetable after picking a date from a shortcut', async () => {
    const props = dockProps();
    const onCalendarClose = jest.fn();
    const view = await render(<PrayerDock {...props} calendarRequested onCalendarClose={onCalendarClose} />);
    await fireEvent.press(screen.getByRole('button', { name: /^15 / }));
    expect(props.clock.goToDay).toHaveBeenCalledTimes(1);
    expect(onCalendarClose).toHaveBeenCalledTimes(1);
    await view.rerender(<PrayerDock {...props} calendarRequested={false} onCalendarClose={onCalendarClose} />);
    expect(screen.getByLabelText('Dölj bönetider')).toBeTruthy();
    expect(screen.getByTestId('prayer-dock-date')).toBeTruthy();
  });

  it('keeps the clock running when the reader taps the selected live date', async () => {
    const props = dockProps();
    await renderOpen(<PrayerDock {...props} />);
    await fireEvent.press(screen.getByTestId('prayer-dock-date'));
    await fireEvent.press(screen.getByLabelText('1 augusti 2026, i dag'));
    expect(screen.queryByTestId('calendar-grid')).toBeNull();
    expect(props.clock.goToDay).not.toHaveBeenCalled();
    expect(props.clock.reset).not.toHaveBeenCalled();
  });

  it.each(['I dag', '1 augusti 2026, i dag'])('returns to real time in the viewed city via %s', async label => {
    const props = dockProps({ mode: 'scrub' });
    const onReturnToLive = jest.fn();
    await renderOpen(<PrayerDock {...props} onReturnToLive={onReturnToLive} />);
    await fireEvent.press(screen.getByTestId('prayer-dock-date'));
    await fireEvent.press(screen.getByLabelText(label));
    expect(props.clock.reset).toHaveBeenCalledTimes(1);
    expect(onReturnToLive).not.toHaveBeenCalled();
    expect(props.clock.goToDay).not.toHaveBeenCalled();
  });

  it('dismisses an external calendar request without changing the date', async () => {
    const props = dockProps();
    const onCalendarClose = jest.fn();
    const view = await render(<PrayerDock {...props} calendarRequested onCalendarClose={onCalendarClose} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Stäng kalendern' }));
    expect(props.clock.goToDay).not.toHaveBeenCalled();
    expect(onCalendarClose).toHaveBeenCalledTimes(1);
    await view.rerender(<PrayerDock {...props} calendarRequested={false} onCalendarClose={onCalendarClose} />);
    expect(screen.getByLabelText('Visa alla bönetider')).toBeTruthy();
  });
});

// The night group. Everything asserted here is a deliberate DIFFERENCE from the six prayer
// rows above it, and each difference exists for a reason a later "make it consistent"
// refactor would erase.
describe('PrayerDock night group', () => {
  const nightProps = () => {
    const props = dockProps();
    return { ...props, settings: { ...DEFAULT_SETTINGS, showNightTimes: true } };
  };

  it('is absent until asked for', async () => {
    await renderOpen(<PrayerDock {...dockProps()} />);
    expect(screen.queryByText('Natten')).toBeNull();
    expect(screen.queryByText(NIGHT_LABELS.middleOfNight)).toBeNull();
    expect(screen.queryByText(NIGHT_LABELS.lastThird)).toBeNull();
  });

  const CAPTION = 'Natten';

  it('is absent until asked for (caption)', async () => {
    await renderOpen(<PrayerDock {...dockProps()} />);
    expect(screen.queryByText(CAPTION)).toBeNull();
  });

  it('shows both landmarks under a caption that names the night', async () => {
    await renderOpen(<PrayerDock {...nightProps()} />);
    expect(screen.getByText(CAPTION)).toBeTruthy();
    expect(screen.getByText(NIGHT_LABELS.middleOfNight)).toBeTruthy();
    expect(screen.getByText(NIGHT_LABELS.lastThird)).toBeTruthy();
  });

  it('stays inside the expanded card — nothing leaks into the collapsed dock', async () => {
    await render(<PrayerDock {...nightProps()} />);
    expect(screen.queryByText(CAPTION)).toBeNull();
    expect(screen.queryByText(NIGHT_LABELS.lastThird)).toBeNull();
  });

  // A prayer row takes the map to the moment that prayer's line reaches the reader. These two
  // have no line, and routinely fall after midnight: a tap would turn the card to the next day
  // and show nothing for it. They are announced, not operable.
  it('does not offer the night rows as buttons', async () => {
    const props = nightProps();
    await renderOpen(<PrayerDock {...props} />);
    // The prayer rows above still are, so this is a difference, not a broken list.
    expect(screen.getByRole('button', { name: /^Fajr / })).toBeTruthy();
    for (const key of NIGHT_ORDER) {
      expect(
        screen.queryByRole('button', { name: new RegExp(`^${NIGHT_SWEDISH_NAMES[key]}`) }),
      ).toBeNull();
      expect(screen.getByLabelText(new RegExp(`^${NIGHT_SWEDISH_NAMES[key]}`))).toBeTruthy();
    }
    expect(props.clock.previewInstant).not.toHaveBeenCalled();
  });

  // These times routinely land after midnight under a card headed with the EVENING's date.
  // Three ways of flagging that were tried and removed — "+1", a per-row weekday, and a
  // "Natten mot söndag" heading — because the clock face already answers it. This pins the
  // outcome: a name and a time, nothing else hanging off the row.
  it('carries no midnight qualifier — the clock already says it', async () => {
    await renderOpen(<PrayerDock {...nightProps()} />);
    const times = computePrayerTimes(STOCKHOLM, new Date(NOW), DEFAULT_SETTINGS);
    const night = computeNightTimes(times);
    const dayStart = startOfZoneDay(NOW);
    const afterMidnight = NIGHT_ORDER.filter((key) => {
      const at = night[key];
      return at !== null && startOfZoneDay(at.getTime()) !== dayStart;
    });
    // Guard the guard: if the fixture day stops producing a post-midnight landmark, the
    // absence assertions below would pass vacuously.
    expect(afterMidnight.length).toBeGreaterThan(0);

    expect(screen.getByText(CAPTION)).toBeTruthy();
    expect(screen.queryByText('+1')).toBeNull();
    expect(screen.queryByText('sön')).toBeNull();
    for (const key of afterMidnight) {
      // The row announces its name and its time — no trailing qualifier.
      expect(screen.getByLabelText(new RegExp(`^${NIGHT_SWEDISH_NAMES[key]} \\d{2}:\\d{2}$`))).toBeTruthy();
    }
  });

  // computeNightTimes returns null where the division would be meaningless (see
  // lib/night-times.ts). The dock must render that as the same em dash an unresolved
  // prayer gets, not as a blank row or a fabricated time.
  it('renders an unusable night as “—”, like any other unresolved time', async () => {
    const props = nightProps();
    await renderOpen(
      <PrayerDock
        {...props}
        settings={{ ...props.settings, highLatitudeRule: 'middleOfTheNight' }}
        times={computePrayerTimes(STOCKHOLM, new Date(Date.UTC(2026, 5, 21, 12)), {
          ...DEFAULT_SETTINGS,
          highLatitudeRule: 'middleOfTheNight',
        })}
      />,
    );
    for (const key of NIGHT_ORDER) {
      expect(screen.getByLabelText(`${NIGHT_SWEDISH_NAMES[key]}, kan inte beräknas`)).toBeTruthy();
    }
  });
});

// REGRESSION (found on an Android emulator at 1.5× and 2× text, 2026-08-25): the open
// card's height was a constant (396 dp, +108 while the night group was on), so it could
// not know the reader's text size. At 1.5× the rows grew, the bottom-pinned content slid
// up past the card's top edge, and the Hijri line — the reason the crown exists — was
// clipped away entirely while "Tisdag 25 augusti" collided with the grab handle.
//
// The open height is now COLLAPSED + whatever the schedule block measures, so it follows
// the text size, the night group, and a longer month name in any future locale. Tested
// further down, in "open height follows the schedule it measured".
//
// Above the Arctic Circle a prayer routinely belongs to a different calendar day than the
// card is headed with, and hh:mm alone cannot say so. At Kiruna on 14 June 2026 the sun never
// sets, adhan's aqrabBalad substitution puts Maghrib at 00:36 the NEXT morning, and the row
// rendered "Maghrib 00:36" directly beneath "ʿAṣr 17:41" — reading as the small hours already
// gone rather than twelve hours away. Found on an emulator, 2026-08-25.
describe('PrayerDock midnight crossing', () => {
  const KIRUNA = { latitude: 67.85572, longitude: 20.22513 };
  // Midsummer, when Kiruna's Maghrib falls past midnight. Local noon so the calendar day is
  // unambiguous whatever zone the suite runs in.
  const MIDSUMMER = Date.UTC(2026, 5, 14, 10, 0, 0);

  // ONE dockProps call. Two would build two independent sets of jest.fn()s, and which set the
  // component received would rest on object-literal key precedence — reorder the keys and the
  // assertions start reading a mock the component never got, which passes silently.
  function polarProps() {
    const base = dockProps();
    const dayStart = startOfZoneDay(MIDSUMMER);
    return {
      ...base,
      times: computePrayerTimes(KIRUNA, zonePrayerDate(dayStart), DEFAULT_SETTINGS),
      clock: { ...base.clock, now: MIDSUMMER, dayStart, todayStart: dayStart },
    };
  }

  it('marks where the schedule crosses midnight', async () => {
    const props = polarProps();
    // Guard the guard: if adhan ever stops putting this day's Maghrib past midnight, every
    // assertion below would pass vacuously.
    const dayEnd = props.clock.dayStart + props.clock.dayLength;
    expect(props.times.maghrib.getTime()).toBeGreaterThanOrEqual(dayEnd);

    await renderOpen(<PrayerDock {...props} />);
    // includeHiddenElements because the rule is deliberately pruned from the accessibility
    // tree: every row below it already carries "efter midnatt" in its own label, and
    // announcing the caption too would read the fact twice for one row. It is a visual
    // grouping, and this asserts it as one.
    expect(screen.getByText('Efter midnatt', { includeHiddenElements: true })).toBeTruthy();
  });

  it('says it in words for a screen reader, which cannot see the rule', async () => {
    await renderOpen(<PrayerDock {...polarProps()} />);
    expect(screen.getByLabelText(/^Maghrib \d{2}:\d{2}, efter midnatt/)).toBeTruthy();
    // The rows before the crossing are untouched — no qualifier, no noise.
    expect(screen.getByLabelText(/^Ẓuhr \d{2}:\d{2}$/)).toBeTruthy();
  });

  it('hands post-midnight rows to the same exact preview as ordinary rows', async () => {
    const props = polarProps();
    await renderOpen(<PrayerDock {...props} />);
    await fireEvent.press(screen.getByRole('button', { name: /^Maghrib / }));
    expect(props.onPrayer).toHaveBeenCalledWith({ key: 'maghrib', at: props.times.maghrib.getTime() });
    await fireEvent.press(screen.getByRole('button', { name: /^Ẓuhr / }));
    expect(props.onPrayer).toHaveBeenCalledWith({ key: 'dhuhr', at: props.times.dhuhr.getTime() });
  });

  it('still paints the next-prayer row brass when it is the one past midnight', async () => {
    // The row that stopped being pressable is very often the NEXT one — at Kiruna in June the
    // next prayer is the 00:36 Maghrib for most of the evening. The brass ground used to live
    // only on the Pressable branch, where it was unreachable-by-accident, so making these rows
    // plain Views left the text emphasised on no background: a half-painted row.
    const base = polarProps();
    const maghribRowBackground = async (nextKey: 'maghrib' | 'asr') => {
      const view = await renderOpen(
        <PrayerDock
          {...base}
          next={{ key: nextKey, at: base.times[nextKey].getTime(), nextDay: false }}
        />,
      );
      const row = view.getByLabelText(/^Maghrib \d{2}:\d{2}, efter midnatt/);
      const flat = StyleSheet.flatten(row.props.style) as { backgroundColor?: string };
      await view.unmount();
      return flat.backgroundColor;
    };
    // Same row, same branch, only `isNext` differs — so the difference IS the highlight.
    expect(await maghribRowBackground('maghrib')).toBeTruthy();
    expect(await maghribRowBackground('asr')).toBeFalsy();
  });

  it('stays out of the way on an ordinary day', async () => {
    // Stockholm in August: every slot lands on the day the card is headed with, so the rule
    // must not appear at all — it is a correction, not decoration.
    await renderOpen(<PrayerDock {...dockProps()} />);
    // Same includeHiddenElements as above, or this would pass whether the rule rendered or
    // not — the caption is invisible to the default query either way.
    expect(screen.queryByText('Efter midnatt', { includeHiddenElements: true })).toBeNull();
    for (const key of PRAYER_ORDER) {
      expect(screen.queryByLabelText(new RegExp(`^${PRAYER_LABELS[key]} .*efter midnatt`))).toBeNull();
    }
  });
});

// How a finished drag on the handle is read. Driving a real gesture through the test renderer
// would exercise gesture-handler's arbitration rather than this rule, so the rule is pure and
// tested directly. `mid` is the halfway height; `startHeight`/`height` are card heights.
describe('resolveToggle — what a finished toggle gesture means', () => {
  const CLOSED = 100;
  const OPEN = 400;
  const MID = 250;
  const at = (o: Partial<Parameters<typeof resolveToggle>[0]>) =>
    resolveToggle({ travelled: 0, startHeight: CLOSED, height: CLOSED, velocityY: 0, mid: MID, ...o });

  // THE BUG THIS PINS: gesture-handler gives the pan priority over the tap as soon as a touch
  // clears its activation slop, so a press whose thumb wobbled a few points arrived here as a
  // drag. Read by height, a card still sitting at its collapsed height is "below MID, so
  // closed" — and the dock sprang back to exactly where it already was, with no state change
  // and no haptic. To the user, pressing the handle simply did nothing, at random.
  it('treats a press that merely drifted as a tap, and toggles', () => {
    // 20 pt: past gesture-handler's ~10 dp activation slop, so this really does arrive as a
    // pan — which is the whole trap — but nowhere near a deliberate pull.
    expect(at({ travelled: 20, startHeight: CLOSED, height: CLOSED + 20 })).toBe(true);
    expect(at({ travelled: 20, startHeight: OPEN, height: OPEN - 20 })).toBe(false);
  });

  // The other side of the same threshold: a pull the user thought better of still snaps back,
  // rather than the fix turning every abandoned drag into a toggle.
  it('still snaps back a small drag the user abandoned', () => {
    expect(at({ travelled: 60, startHeight: CLOSED, height: CLOSED + 60 })).toBe(false);
  });

  // The card is clamped at both ends, so pushing DOWN on an already-closed dock moves it zero
  // points. Measuring the CARD rather than the finger would score that as a no-travel press and
  // open the very thing being pushed shut.
  it('does not open a closed dock that was pushed further shut', () => {
    expect(at({ travelled: 90, startHeight: CLOSED, height: CLOSED, velocityY: 600 })).toBe(false);
  });

  // Likewise a drag that went up and came back: its FINAL translation is zero, so reading that
  // instead of the peak would open a card the user had just decided against.
  it('does not open a drag the user took back to where it started', () => {
    expect(at({ travelled: 120, startHeight: CLOSED, height: CLOSED })).toBe(false);
  });

  // Past the slop it is a real drag, and the ordinary rules apply.
  it('lets a real drag be decided by fling direction, then by position', () => {
    // A fling wins over position: released low, but thrown upward.
    expect(at({ travelled: 60, height: CLOSED + 40, velocityY: -900 })).toBe(true);
    // Thrown downward from high up.
    expect(at({ travelled: 200, height: OPEN - 20, velocityY: 900 })).toBe(false);
    // Slow releases go to the nearer end.
    expect(at({ travelled: 200, height: MID + 1 })).toBe(true);
    expect(at({ travelled: 200, height: MID - 1 })).toBe(false);
  });
});

describe('PrayerDock open height follows the schedule it measured', () => {
  const COLLAPSED = dockMetrics(1).collapsed;
  beforeEach(() => { jest.useFakeTimers({ doNotFake: ['queueMicrotask'] }); });
  afterEach(() => { jest.useRealTimers(); });

  async function measure(height: number, headerHeight = 64) {
    await fireEvent(screen.getByTestId('dock-calendar-header', { includeHiddenElements: true }), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 320, height: headerHeight } },
    });
    // includeHiddenElements: the block is hidden from assistive tech while the dock is shut
    // (that is the point — nothing behind the card should be announced), but it is still in
    // the tree and still laid out.
    await fireEvent(screen.getByTestId('dock-schedule', { includeHiddenElements: true }), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 320, height: height - headerHeight } },
    });
  }
  /** The card as drawn, once its spring has come to rest. */
  async function cardHeight(): Promise<number> {
    await act(async () => { jest.advanceTimersByTime(2000); });
    return animatedStyle(screen.getByTestId('prayer-dock')).height;
  }

  it('opens to the summary plus the schedule it measured', async () => {
    await render(<PrayerDock {...dockProps()} />);
    expect(await cardHeight()).toBeCloseTo(COLLAPSED);
    // The rows are measured in the same breath as the first opening.
    await toggleDock();
    await measure(260);
    expect(await cardHeight()).toBeCloseTo(COLLAPSED + 260);
    await toggleDock();
    expect(await cardHeight()).toBeCloseTo(COLLAPSED);
  });

  it('keeps its open height settled through one-pixel layout feedback, and resizes for content', async () => {
    // On Android the open calendar header measured alternately just below and
    // just above 60 dp. Each reading changed the target and triggered another layout.
    await renderOpen(<PrayerDock {...dockProps()} />);
    const scale = Dimensions.get('window').scale;
    const measurePixels = (header: number, rows: number) => measure((header + rows) / scale, header / scale);
    await measurePixels(157, 708);
    await measurePixels(158, 709);
    const reserved = await cardHeight();
    expect(reserved).toBeGreaterThanOrEqual(COLLAPSED + (158 + 709) / scale);
    for (let cycle = 0; cycle < 3; cycle++) {
      await measurePixels(157, 708);
      expect(await cardHeight()).toBe(reserved);
      await measurePixels(158, 709);
      expect(await cardHeight()).toBe(reserved);
    }
    await measure(390, 80);
    expect(await cardHeight()).toBeCloseTo(COLLAPSED + 390);
    await measure(250, 52);
    expect(await cardHeight()).toBeCloseTo(COLLAPSED + 250);
  });

  // An urgent layout can arrive after Back starts closing the dock and before
  // React commits the lower-priority flag. It must not send the card up again.
  it('goes on closing through a late measurement, and tells the host once', async () => {
    const ref = createRef<PrayerDockHandle>();
    const report = jest.fn<(open: boolean) => void>();
    await renderOpen(<PrayerDock {...dockProps()} ref={ref} onExpandedChange={report} />);
    const react = jest.requireActual<typeof import('react')>('react');
    let commit: Parameters<typeof react.startTransition>[0] | undefined;
    const transition = jest.spyOn(react, 'startTransition').mockImplementationOnce((update) => {
      commit = update;
    });
    try {
      await act(() => { expect(ref.current?.collapse()).toBe(true); });
      await measure(260);
      await act(async () => { await commit?.(); });
      expect(screen.getByLabelText('Visa alla bönetider')).toBeTruthy();
      expect(await cardHeight()).toBeCloseTo(COLLAPSED);
      expect(report.mock.calls).toEqual([[true], [false]]);
    } finally {
      transition.mockRestore();
    }
  });

  // What the same block measures at the OS's largest text size: every row taller, the crown two
  // bigger lines. A constant would leave ~150 dp of it above the card's top edge. The night
  // group switched on under an open card is the same case, one size smaller.
  it.each([430, 368])('follows the block when it grows to %i under an open card', async (height) => {
    await renderOpen(<PrayerDock {...dockProps()} />);
    await measure(260);
    await cardHeight();
    await measure(height);
    expect(await cardHeight()).toBeCloseTo(COLLAPSED + height);
  });

  // THE BUG THIS PINS: the block is laid out while the dock is shut too, but the rows are
  // NOT in it then — they are unmounted so a screen reader cannot read a schedule that is
  // behind a closed card. Taking that measurement as the open height set EXPANDED to a
  // number with no schedule inside it, and the dock then opened in two stages: a drag could
  // only pull the card up to the sliver that height described, it sat there under the thumb
  // however much further you pulled, and it reached its real height only after release —
  // when mounting the rows re-laid the block out and sprang the card the rest of the way.
  // That is what "the dock doesn't open until I let go" was.
  it('ignores a layout taken while the rows are not in the block', async () => {
    await render(<PrayerDock {...dockProps()} />);
    // A closed-dock layout: 74 dp is about what the date crown alone occupies.
    await measure(74);
    await toggleDock();
    // Opened to the fallback, NOT to a card the height of its own date crown.
    expect(await cardHeight()).toBeCloseTo(COLLAPSED + SCHEDULE_FALLBACK_HEIGHT);
  });

  // ʿIshāʾ was under the fold on a 360 dp phone, and nothing on the card said so.
  it('shows the whole day when it fits below the map\'s top row, and fades the edge when it does not', async () => {
    const window = { width: 360, height: 740, scale: 3, fontScale: 1 };
    Dimensions.set({ window, screen: window });
    await renderOpen(<PrayerDock {...dockProps()} />);
    await measure(340);
    const list = () => screen.getByTestId('dock-schedule-scroll').props;
    expect(list()).toMatchObject({ scrollEnabled: false, fadingEdgeLength: 0 });
    await measure(700);
    expect(list()).toMatchObject({ scrollEnabled: true, fadingEdgeLength: 44 });
  });

  it('stays below the map\'s top row with a long timetable on a compact phone', async () => {
    const window = { width: 375, height: 667, scale: 2, fontScale: 1 };
    Dimensions.set({ window, screen: window });
    await renderOpen(<PrayerDock {...dockProps()} />);
    await measure(480);
    expect(window.height - await cardHeight()).toBeGreaterThan(80);
    expect(screen.getByTestId('dock-schedule-scroll').props.scrollEnabled).toBe(true);
    await measure(240);
    expect(await cardHeight()).toBeCloseTo(COLLAPSED + 240);
    expect(screen.getByTestId('dock-schedule-scroll').props.scrollEnabled).toBe(false);
  });

  // The schedule must remain reachable when large text exceeds the available map area.
  it('gives large text more room while bounding the scrollable schedule on a small screen', async () => {
    const window = { width: 320, height: 640, scale: 2, fontScale: 2 };
    Dimensions.set({ window, screen: window });
    await renderOpen(<PrayerDock {...dockProps()} />);
    await fireEvent(screen.getByTestId('dock-schedule'), 'layout', { nativeEvent: { layout: { height: 900 } } });
    const height = await cardHeight();
    expect(height).toBeLessThan(640);
    expect(height).toBeGreaterThan(COLLAPSED);
    const scroll = oneOfType(ScrollView, 'schedule scroller');
    expect(scroll.props.scrollEnabled).toBe(true);
    expect(StyleSheet.flatten(scroll.props.style).maxHeight).toBeLessThan(900);
    const nextDay = StyleSheet.flatten(screen.getByRole('button', { name: 'Nästa dag' }).props.style);
    expect(nextDay.width).toBeGreaterThanOrEqual(48);
    expect(nextDay.height).toBeGreaterThanOrEqual(48);
  });
});


describe('map dismissal', () => {
  afterEach(() => { jest.restoreAllMocks(); });

  it('closes an open dock without changing the selected time and allows reopening', async () => {
    const ref = createRef<PrayerDockHandle>();
    const props = dockProps();
    // A map tap putting the dock away is a dismissal, which lib/haptics keeps silent; it
    // used to fire the toggle tick meant for the reader's own drag or tap on the dock.
    const toggle = jest.spyOn(jest.requireActual<typeof import('@/lib/haptics')>('@/lib/haptics'), 'hapticToggle');
    await renderOpen(<PrayerDock {...props} ref={ref} />);
    toggle.mockClear();
    await act(() => { expect(ref.current?.collapse()).toBe(true); });
    expect(toggle).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Visa alla bönetider')).toBeTruthy();
    expect(props.clock.reset).not.toHaveBeenCalled();
    expect(props.clock.setFraction).not.toHaveBeenCalled();
    await act(() => { expect(ref.current?.collapse()).toBe(false); });
    await fireEvent(screen.getByTestId('prayer-dock-toggle'), 'accessibilityTap');
    expect(screen.getByLabelText('Dölj bönetider')).toBeTruthy();
    await fireEvent(screen.getByTestId('prayer-dock-toggle'), 'accessibilityAction', {
      nativeEvent: { actionName: 'activate' },
    });
    expect(screen.getByLabelText('Visa alla bönetider')).toBeTruthy();
    expect(props.clock.setFraction).not.toHaveBeenCalled();
    await act(() => { expect(ref.current?.collapse()).toBe(false); });
  });
});

// The timeline is the only pan that begins without any travel.
describe('the scrubber gesture', () => {
  afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

  type PanConfig = {
    minDistance?: number;
    onBegin: (e: { x: number }) => void;
    onUpdate: (e: { x: number; translationY?: number }) => void;
    onFinalize: (event?: { canceled: boolean }) => void;
  };

  async function scrubber(fraction = 0.5) {
    const gh = jest.requireMock<{ usePanGesture: (c: PanConfig) => unknown }>('react-native-gesture-handler');
    let config: PanConfig | null = null;
    const original = gh.usePanGesture;
    jest.spyOn(gh, 'usePanGesture').mockImplementation((c: PanConfig) => {
      if (c.minDistance === 0) config = c;
      return original(c);
    });
    const props = dockProps({ fraction });
    await render(<PrayerDock {...props} />);
    await fireEvent(screen.getByRole('adjustable', { name: 'Dagens tidslinje' }), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 348, height: 60 } },
    });
    if (!config) throw new Error('no scrub pan was built');
    const setFraction = props.clock.setFraction as jest.Mock<(f: number) => void>;
    /** The clock's time reaching the dock, as React commits it. */
    const commit = (f: number) => screen.rerender(<PrayerDock {...props} clock={{ ...props.clock, fraction: f, mode: 'scrub' }} />);
    return { pan: config as PanConfig, setFraction, commit };
  }

  it('keeps time live on a thumb tap, a vertical brush and an interrupted tap', async () => {
    const { pan, setFraction } = await scrubber(0);
    pan.onBegin({ x: 24 });
    pan.onUpdate({ x: 28 });
    pan.onFinalize();
    pan.onBegin({ x: 160 });
    pan.onUpdate({ x: 164, translationY: 15 });
    pan.onUpdate({ x: 180, translationY: 20 });
    pan.onFinalize();
    pan.onBegin({ x: 300 });
    pan.onFinalize({ canceled: true });
    await crossToJs();
    expect(setFraction).not.toHaveBeenCalled();
  });

  it.each([0, 1])('picks up the thumb from the outside gutter at fraction %i', async (fraction) => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask'] });
    const { pan, setFraction } = await scrubber(fraction);
    const target = screen.getByRole('adjustable', { name: 'Dagens tidslinje' });
    expect(StyleSheet.flatten(target.props.style)).toMatchObject({ paddingHorizontal: 24 });
    const x = fraction === 0 ? 4 : 344;
    pan.onBegin({ x });
    await crossToJs();
    expect(setFraction).not.toHaveBeenCalled();
    pan.onUpdate({ x: x + 3 });
    await crossToJs();
    expect(setFraction).not.toHaveBeenCalled();
    pan.onUpdate({ x: x + (fraction === 0 ? 12 : -12) });
    await crossToJs();
    const { marks, clock } = dockProps();
    const warp = makeTimelineWarp(marks.map(m => m.fraction), clock.dayLength);
    expect(setFraction).toHaveBeenLastCalledWith(warp.toTime(fraction === 0 ? 12 / 300 : 288 / 300));
    pan.onFinalize();
  });

  // THE BUG THIS PINS: every scrub step was its own hop to JS, and behind a slow field
  // rebuild they queued, so the lines replayed positions the finger had already left. With
  // JS busy (no ack yet), the steps in between are coalesced: the clock gets the first
  // position, then the newest one once JS answers — never the ones between.
  it('hands JS only the newest position while it is busy', async () => {
    const worklets = jest.requireMock<{ scheduleOnUI: (fn: (...args: unknown[]) => void, ...args: unknown[]) => void }>('react-native-worklets');
    const acks: (() => void)[] = [];
    // Hold back ONLY the scrubber's own acknowledgement. Reanimated schedules its own work
    // through this same function, and swallowing that would stall the library under test.
    const deliver = worklets.scheduleOnUI;
    jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn, ...args) => {
      if (fn.name === 'ackScrubStep') acks.push(fn);
      else deliver(fn, ...args);
    });
    const { pan, setFraction } = await scrubber();
    setFraction.mockClear();
    pan.onBegin({ x: 0 });
    for (const x of [40, 80, 120, 160]) pan.onUpdate({ x });
    await crossToJs();
    expect(setFraction).toHaveBeenCalledTimes(1);
    acks.shift()!();
    await crossToJs();
    expect(setFraction).toHaveBeenCalledTimes(2);
    pan.onUpdate({ x: 160 + 1e-9 }); // under the send step: noise, not a position
    acks.shift()!();
    await crossToJs();
    expect(setFraction).toHaveBeenCalledTimes(2);
    const [[first], [newest]] = setFraction.mock.calls as [[number], [number]];
    expect(newest).toBeGreaterThan(first);
  });

  // THE BUG THIS PINS: a second drag ending where the first did was never sent, because the
  // mailbox still remembered sending that value — with the clock moved by Nu in between,
  // the map stayed on now while the thumb sat at the end of the day.
  it('sends every drag, even one landing where the last one ended', async () => {
    // Frames are stepped by hand below; the worklet→JS hop is a microtask and stays real,
    // or Jest's fake clock would hold it back as well.
    jest.useFakeTimers({ doNotFake: ['queueMicrotask'] });
    const { pan, setFraction } = await scrubber();
    setFraction.mockClear();
    pan.onBegin({ x: 324 });
    pan.onFinalize();
    await crossToJs();
    const afterFirst = setFraction.mock.calls.length;
    expect(afterFirst).toBeGreaterThan(0);
    // JS's acknowledgement reaches the UI thread on the next frame. The second drag starts
    // after it, so what it finds is a mailbox at rest that still remembers the last send.
    await nextFrame();
    pan.onBegin({ x: 324 });
    pan.onUpdate({ x: 336 });
    pan.onFinalize();
    await crossToJs();
    expect(setFraction.mock.calls.length).toBeGreaterThan(afterFirst);
  });

  // THE BUG THIS PINS: the headline said 08:48 with the thumb at 16. An older position's
  // commit landed after the release and pulled the thumb back; the last one's commit was
  // recognised as the finger's own and skipped, so nothing ever brought it forward again.
  it('leaves the thumb where the finger let go when older positions commit late', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask'] });
    const { pan, setFraction, commit } = await scrubber();
    const thumbX = () => animatedStyle(screen.getByTestId('timeline-thumb', { includeHiddenElements: true })).transform[0].translateX;
    setFraction.mockClear();
    pan.onBegin({ x: 24 + 200 });
    for (const x of [260, 290]) {
      pan.onUpdate({ x });
      await crossToJs();
      await nextFrame();
    }
    pan.onUpdate({ x: 100 });
    pan.onFinalize();
    await crossToJs();
    await nextFrame();
    const released = thumbX();
    const times = setFraction.mock.calls.map(([f]) => f);
    expect(times.length).toBeGreaterThanOrEqual(3);
    for (const f of times) {
      await commit(f);
      for (let i = 0; i < 30; i++) await nextFrame();
      expect(thumbX()).toBeCloseTo(released, 3);
    }
    // Any other move of the clock still takes the thumb along.
    await commit(0.9);
    for (let i = 0; i < 30; i++) await nextFrame();
    expect(thumbX()).toBeGreaterThan(released + 50);
  });

  it('ignores jitter around a prayer, re-arms after travel and skips a cancelled release', async () => {
    const haptics = jest.requireActual<typeof import('@/lib/haptics')>('@/lib/haptics');
    const tick = jest.spyOn(haptics, 'hapticSelection');
    const release = jest.spyOn(haptics, 'hapticRelease');
    const { pan } = await scrubber();
    const { marks, clock } = dockProps();
    const warp = makeTimelineWarp(marks.map(m => m.fraction), clock.dayLength);
    const x = 24 + warp.toTrack(1 / PRAYER_ORDER.length) * 300;
    pan.onBegin({ x: x - 10 });
    for (const delta of [1, -1, 1, -1, 2, 8]) pan.onUpdate({ x: x + delta });
    await crossToJs();
    expect(tick).toHaveBeenCalledTimes(1);
    pan.onUpdate({ x: x - 6 });
    pan.onFinalize({ canceled: true });
    await crossToJs();
    expect(tick).toHaveBeenCalledTimes(2);
    expect(release).not.toHaveBeenCalled();
  });

  it('gives a tap one tick and a drag two', async () => {
    const haptics = jest.requireActual<typeof import('@/lib/haptics')>('@/lib/haptics');
    const release = jest.spyOn(haptics, 'hapticRelease');
    const { pan } = await scrubber();
    pan.onBegin({ x: 20 });
    pan.onFinalize();
    await crossToJs();
    expect(release).not.toHaveBeenCalled();
    pan.onBegin({ x: 20 });
    pan.onUpdate({ x: 120 });
    pan.onFinalize();
    await crossToJs();
    expect(release).toHaveBeenCalledTimes(1);
  });
});

describe('the dock drag', () => {
  afterEach(() => { jest.restoreAllMocks(); });

  it('only hands the remaining pull to the dock once a long schedule reaches the top', () => {
    expect(schedulePull(-50, 0, 50)).toBe(0);
    expect(schedulePull(30, 60, 30)).toBe(0);
    expect(schedulePull(60, 60, 0)).toBe(0);
    expect(schedulePull(150, 60, 0)).toBe(90);
    expect(schedulePull(20, 60, 40)).toBe(0);
  });

  it('lets a downward drag on a prayer row dismiss a schedule that fits', async () => {
    const props = dockProps();
    await renderOpen(<PrayerDock {...props} />);
    await fireEvent(screen.getByTestId('dock-schedule'), 'layout', { nativeEvent: { layout: { height: 310 } } });
    const scroll = screen.getByTestId('dock-schedule-scroll');
    expect(scroll.props.scrollEnabled).toBe(false);
    expect(scroll.props.bounces).toBe(false);
    const list = allOfType(GestureDetector).find(d => d.props.gesture.type === 'simultaneous');
    const pan = list!.props.gesture.gestures.find((g: { type: string }) => g.type === 'pan').config;
    const drag = async (translationY: number, canceled = false) => {
      await act(() => {
        pan.onBegin();
        pan.onActivate();
        pan.onUpdate({ translationY });
        pan.onDeactivate({ canceled, velocityY: 100 });
        pan.onFinalize();
      });
      await crossToJs();
    };
    await drag(-100);
    await drag(110, true);
    expect(screen.getByLabelText('Dölj bönetider')).toBeTruthy();
    await drag(110);
    expect(screen.getByLabelText('Visa alla bönetider')).toBeTruthy();
    expect(props.onPrayer).not.toHaveBeenCalled();
  });

  // THE BUG THIS PINS: with no activation offsets a sideways swipe across the hero activated
  // the dock's drag, moved almost nothing vertically, and was resolved as a tap — so brushing
  // the dock on the way to the map opened it. Both toggle pans (handle and hero) must need
  // vertical travel to start, and give up on horizontal travel first.
  it('only starts on vertical travel, on the handle and on the hero', async () => {
    type Pan = {
      activeOffsetY?: [number, number];
      failOffsetX?: [number, number];
      maxPointers?: number;
      onActivate: () => void;
      onUpdate: (event: { translationY: number }) => void;
      onDeactivate: (event: { canceled: boolean; velocityY: number }) => void;
    };
    const gh = jest.requireMock<{ usePanGesture: (c: Pan) => unknown }>('react-native-gesture-handler');
    const toggles: Pan[] = [];
    const original = gh.usePanGesture;
    jest.spyOn(gh, 'usePanGesture').mockImplementation((c: Pan) => {
      if (c.activeOffsetY) toggles.push(c);
      return original(c);
    });
    const onExpandedChange = jest.fn();
    await render(<PrayerDock {...dockProps()} onExpandedChange={onExpandedChange} />);
    onExpandedChange.mockClear();
    expect(toggles.length).toBeGreaterThanOrEqual(2);
    for (const pan of toggles.slice(-2)) {
      expect(pan.maxPointers).toBe(1);
      const [up, down] = pan.activeOffsetY ?? [];
      const [left, right] = pan.failOffsetX ?? [];
      expect(up).toBeLessThan(0);
      expect(down).toBeGreaterThan(0);
      expect(left).toBeLessThan(0);
      expect(right).toBeGreaterThan(0);
      pan.onActivate();
      pan.onUpdate({ translationY: -120 });
      pan.onDeactivate({ canceled: true, velocityY: -800 });
    }
    const summary = last(toggles);
    summary.onActivate();
    summary.onUpdate({ translationY: -13 });
    summary.onDeactivate({ canceled: false, velocityY: -90 });
    await crossToJs();
    expect(onExpandedChange).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Visa alla bönetider')).toBeTruthy();
  });
});

it('includes weather in the prayer row without changing its timeline action', async () => {
  const props = dockProps();
  const at = () => ({ temperature: -3, icon: 'snow' as const, condition: 'Snöfall', code: 26 });
  await renderOpen(<PrayerDock {...props} forecast={{ at, journey: at, days: [], created: NOW, start: NOW }} />);
  const row = screen.getByRole('button', { name: /Fajr .*Snöfall/ });
  expect(within(screen.getByTestId('dock-summary')).getByText('−3°')).toBeTruthy();
  await fireEvent.press(row);
  expect(props.onPrayer).toHaveBeenCalledWith({ key: 'fajr', at: props.times.fajr.getTime() });
});

it('keeps the Fajr wake action separate from prayer selection, hidden for a city preview', async () => {
  const kit = jest.replaceProperty(alarms, 'alarmKit', { supported: true } as alarms.AlarmBridge);
  try {
    const props = dockProps();
    const next = { key: 'fajr' as const, at: NOW + 16 * 3600000, nextDay: true };
    const view = await renderOpen(<PrayerDock {...props} next={next} />);
    const label = 'Ställ in Fajr-larm för nästa Fajr';
    await fireEvent.press(screen.getByLabelText(label));
    expect(router.navigate).toHaveBeenCalledWith('/fajr-larm');
    expect(props.onPrayer).not.toHaveBeenCalled();
    await view.rerender(<PrayerDock {...props} next={next} previewingPlace />);
    expect(screen.queryByLabelText(label)).toBeNull();
    await view.rerender(<PrayerDock {...props} clock={{ ...props.clock, now: props.times.fajr.getTime() - 600000 }} />);
    const schedule = screen.getByTestId('dock-schedule');
    const action = screen.getByTestId('dock-fajr-alarm');
    expect(action.parent).toBe(schedule);
    expect(schedule.children.indexOf(action)).toBeGreaterThanOrEqual(6);
    await fireEvent.press(screen.getByRole('button', { name: /^Fajr / }));
    expect(props.onPrayer).toHaveBeenCalledTimes(1);
  } finally { kit.restore(); }
});

// Only that the dock shows it, and passes on whether it is live. What the line may say, and
// when, is held in lib/day-line.test.ts.
describe('the line under the date', () => {
  function on(now: number, clock: Partial<SolarClock> = {}) {
    const dayStart = startOfZoneDay(now);
    const base = dockProps({ now, dayStart, todayStart: dayStart, ...clock });
    return { ...base, times: computePrayerTimes(STOCKHOLM, zonePrayerDate(dayStart), DEFAULT_SETTINGS) };
  }

  it('says that the clock changes tonight, and only while the card is live', async () => {
    const evening = Date.UTC(2027, 2, 27, 17);
    const view = await renderOpen(<PrayerDock {...on(evening)} />);
    expect(screen.getByText(/^I natt ställs klockan fram/)).toBeTruthy();
    // The same day looked at from another hour: »i natt« is not that hour's to say.
    await view.rerender(<PrayerDock {...on(evening, { mode: 'scrub' })} />);
    expect(screen.queryByText(/^I natt/)).toBeNull();
  });

  it('is absent on an ordinary day', async () => {
    await renderOpen(<PrayerDock {...on(Date.UTC(2026, 7, 5, 12))} />);
    const texts = within(screen.getByTestId('dock-calendar-header')).getAllByText(/./);
    expect(texts).toHaveLength(2);
  });
});

it('writes the time left in the words the rest of the app uses', async () => {
  const props = dockProps();
  const view = await render(<PrayerDock {...props} next={{ key: 'asr', at: NOW + (9 * 60 + 59) * 60_000, nextDay: false }} />);
  expect(screen.getByLabelText('om 9 tim 59 min')).toHaveTextContent('om 9 tim 59 min');
  await view.rerender(<PrayerDock {...props} next={{ key: 'asr', at: NOW + 12 * 60_000, nextDay: false }} />);
  expect(screen.getByLabelText('om 12 min')).toHaveTextContent('om 12 min');
});

// The way out of a preview is drawn 23 dp tall. The summary line under it is free to borrow.
it('gives the way back to now a full target', async () => {
  await render(<PrayerDock {...dockProps({ mode: 'scrub' })} />);
  const slop = allOfType(Pressable).find(({ props }) => props.accessibilityLabel === 'Återgå till nu')!.props.hitSlop;
  expect(slop.bottom).toBeGreaterThanOrEqual(18);
  // The handle lies above and keeps its own taps.
  expect(slop.top).toBeUndefined();
});

// An open dock counts down and is scrubbed many times a second. The six rows say the same thing
// throughout, and used to be drawn again for each step.
it('does not draw the rows again while only the clock moves', async () => {
  const props = dockProps();
  const read = jest.fn<(at: number) => undefined>();
  const forecast = { at: read, journey: () => undefined, days: [], created: NOW, start: NOW };
  const view = await renderOpen(<PrayerDock {...props} forecast={forecast} />);
  const fajr = props.times.fajr.getTime();
  const rows = () => read.mock.calls.filter(([at]) => at === fajr).length;
  expect(rows()).toBeGreaterThan(0);
  read.mockClear();
  for (let i = 1; i <= 5; i++) {
    await view.rerender(<PrayerDock {...props} forecast={forecast} onPrayer={jest.fn()}
      next={{ ...props.next }} clock={{ ...props.clock, mode: 'scrub', now: NOW + i * 60_000 }} />);
  }
  expect(rows()).toBe(0);

  // The rows still act on what the dock was given last.
  const latest = jest.fn();
  await view.rerender(<PrayerDock {...props} forecast={forecast} onPrayer={latest} />);
  await fireEvent.press(screen.getByRole('button', { name: /^Fajr / }));
  expect(latest).toHaveBeenCalledWith({ key: 'fajr', at: fajr });
});

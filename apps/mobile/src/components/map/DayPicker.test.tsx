import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet, useWindowDimensions } from 'react-native';

import * as haptics from '@/lib/haptics';
import { addZoneDays, getDisplayZone, setDisplayZone, startOfZoneDay, zoneParts } from '@/lib/zone-time';
import { adjacentMonth, DayPicker, GRID_CELLS, hijriSpan, monthGrid } from './DayPicker';
import { first } from '@/test-utils/at';
import { allOfType, hostsOfType } from '@/test-utils/rendered';
import { MoonDisc } from '@/components/moon/MoonDisc';

const day = (y: number, m: number, d: number) => startOfZoneDay(Date.UTC(y, m - 1, d, 12));

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true, default: jest.fn(),
}));

beforeEach(() => {
  jest.mocked(useWindowDimensions).mockReturnValue({
    width: 411, height: 914, scale: 2.625, fontScale: 1,
  });
});

async function renderPicker(dayStart: number, todayStart = dayStart) {
  const onPick = jest.fn();
  const onClose = jest.fn();
  await render(
    <DayPicker dayStart={dayStart} todayStart={todayStart} onPick={onPick} onClose={onClose} />,
  );
  return { onPick, onClose };
}

describe('monthGrid', () => {
  it('spans exactly the month the anchor falls in, from any day of it', () => {
    for (const d of [1, 14, 31]) {
      const grid = monthGrid(day(2026, 7, d));
      const days = grid.cells.filter((c): c is number => c != null);
      expect(days).toHaveLength(31); // July
      expect(zoneParts(grid.first).d).toBe(1);
      expect(zoneParts(grid.last).d).toBe(31);
      expect(grid.title).toBe('juli 2026');
    }
  });

  // Monday-first, as Swedish calendars are. 1 July 2026 is a Wednesday, so two blanks.
  it('pads the first row so the 1st lands under its weekday', () => {
    const grid = monthGrid(day(2026, 7, 15));
    expect(grid.cells.slice(0, 3)).toEqual([null, null, grid.first]);
  });

  // REGRESSION (found on an emulator, 2026-08-25): the grid was as tall as the month
  // needed — four rows for a February starting on a Monday, six for a 31-day month
  // starting on a Sunday. The sheet is anchored to the dock's bottom and grows upward, so
  // paging between two such months slid the ‹ › ✕ row up to 80 dp up from under the
  // reader's finger; the tap that followed landed in the grid, which PICKS a day and
  // closes the sheet. Every month is six rows now, whatever it holds.
  it('is always six rows tall, whatever the month', () => {
    const shortest = monthGrid(day(2027, 2, 10)); // 28 days, starts Monday — 4 rows of days
    const longest = monthGrid(day(2026, 11, 10)); // 30 days, starts Sunday — 6 rows of days
    for (const grid of [shortest, longest, monthGrid(day(2026, 7, 15))]) {
      expect(grid.cells).toHaveLength(GRID_CELLS);
    }
    // The padding is trailing blanks, not repeated or invented days.
    expect(shortest.cells.filter((c) => c != null)).toHaveLength(28);
    expect(first(shortest.cells.slice(-1), 'last cell')).toBeNull();
  });

  it('handles February, leap and common', () => {
    expect(monthGrid(day(2027, 2, 10)).cells.filter(Boolean)).toHaveLength(28);
    expect(monthGrid(day(2028, 2, 10)).cells.filter(Boolean)).toHaveLength(29);
  });

  // The month containing the 25-hour autumn day. Building the grid by stepping days is
  // exactly where a naive +24 h would stall and loop forever (or duplicate the 25th).
  it('walks a month containing a DST transition without stalling or duplicating', () => {
    const october = monthGrid(day(2026, 10, 4));
    const days = october.cells.filter((c): c is number => c != null);
    expect(days).toHaveLength(31);
    expect(new Set(days).size).toBe(31);
    expect(days.map((d) => zoneParts(d).d)).toEqual(
      Array.from({ length: 31 }, (_, i) => i + 1),
    );
  });
});

// THE BUG THIS GUARDS, and it was in the first version of this file: paging by "anchor ±
// 28 days" leaves you in the SAME month whenever the month is longer than 28 days and the
// anchor is early in it — from 1 July, +28 is 29 July. The pager silently did nothing.
describe('adjacentMonth', () => {
  it.each([
    [day(2026, 1, 1), 2, 12],
    [day(2026, 7, 1), 8, 6],
    [day(2026, 7, 31), 8, 6],
    [day(2026, 12, 31), 1, 11],
    [day(2027, 2, 28), 3, 1],
    [day(2028, 2, 29), 3, 1],
    [day(2026, 10, 25), 11, 9],
  ])('steps off the end of the month, not 28 days along', (anchor, nextMo, prevMo) => {
    expect(zoneParts(adjacentMonth(anchor, 1))).toMatchObject({ mo: nextMo, d: 1 });
    expect(zoneParts(adjacentMonth(anchor, -1)).mo).toBe(prevMo);
  });

  it('crosses the year in both directions', () => {
    expect(zoneParts(adjacentMonth(day(2026, 12, 5), 1)).y).toBe(2027);
    expect(zoneParts(adjacentMonth(day(2026, 1, 5), -1))).toMatchObject({ y: 2025, d: 31 });
  });

  it('always lands inside the adjacent month, never skipping one', () => {
    // Walk a whole year forward one month at a time; every step must advance by exactly
    // one month. A 28-day step would repeat January, July, August, October and December.
    let anchor = day(2026, 1, 15);
    const seen: number[] = [];
    for (let i = 0; i < 12; i++) {
      seen.push(zoneParts(anchor).mo);
      anchor = adjacentMonth(anchor, 1);
    }
    expect(seen).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });
});

// The line under the sheet's title: which Hijri months the Gregorian month on screen spans.
describe('hijriSpan', () => {
  it('names both months and writes a shared year once', () => {
    expect(hijriSpan(monthGrid(day(2026, 9, 10)))).toBe('Rabīʿ al-awwal – Rabīʿ al-ākhir 1448');
  });

  // June 2026 contains 1 Muḥarram 1448. Writing the year once there would put Dhū al-ḥijja in
  // the wrong year — the one span where "month – month year" is simply false.
  it('writes each year when the span crosses Muḥarram', () => {
    expect(hijriSpan(monthGrid(day(2026, 6, 10)))).toBe('Dhū al-ḥijja 1447 – Muḥarram 1448');
  });

  // Same adjustment the dock's own Hijri line takes, so the sheet and the crown agree.
  it('honours the reader’s Hijri offset', () => {
    const grid = monthGrid(day(2026, 9, 10));
    expect(hijriSpan(grid, 30)).not.toBe(hijriSpan(grid));
  });
});

describe('DayPicker', () => {
  // Forty-two array entries did not mean six equal-height weeks: padding-only
  // blank cells collapsed a whole empty week to 10dp and moved the month controls.
  it.each([day(2027, 2, 10), day(2026, 11, 10)])(
    'gives blank weeks the same rendered height as populated weeks for %s',
    async (viewed) => {
      await renderPicker(viewed);
      const cells = screen.getByTestId('calendar-grid').children;
      expect(cells).toHaveLength(GRID_CELLS);
      const heights = cells.map((cell) => {
        if (typeof cell === 'string') throw new Error('calendar cell must be a view');
        return StyleSheet.flatten(cell.props.style).height;
      });
      expect(new Set(heights)).toEqual(new Set([66]));
    },
  );

  it.each([
    { width: 411, fontScale: 1, compact: false },
    { width: 411, fontScale: 1.3, compact: true },
    { width: 320, fontScale: 2, compact: true },
  ])('keeps caption space without clipping enlarged text at %j', async ({ width, fontScale, compact }) => {
    jest.mocked(useWindowDimensions).mockReturnValue({
      width, height: 914, scale: 2.625, fontScale,
    });
    await renderPicker(day(2026, 11, 10));
    const caption = screen.getByTestId('calendar-hijri-caption');
    expect(caption.props.numberOfLines).toBeUndefined();
    expect(StyleSheet.flatten(caption.props.style).minHeight).toBe(40 * fontScale);
    const header = within(screen.getByTestId('calendar-header'));
    expect(header.getByLabelText('Stäng kalendern')).toBeTruthy();
    expect(screen.getAllByLabelText('I dag')).toHaveLength(1);
    expect(!!header.queryByLabelText('I dag')).toBe(!compact);
  });

  it('keeps a visible moon phase for every date, including past dates', async () => {
    await renderPicker(day(2026, 9, 20));
    const moons = allOfType(MoonDisc);
    expect(moons).toHaveLength(30);
    const todayMoon = moons[19]!;
    for (const moon of moons) {
      expect(moon.props.size).toBeGreaterThanOrEqual(20);
      expect(moon.props.lit).toBe(todayMoon.props.lit);
      expect(moon.props.dark).toBe(todayMoon.props.dark);
      expect(moon.props.rim).toBe(todayMoon.props.rim);
    }
  });

  it('opens on the month of the day being viewed', async () => {
    await renderPicker(day(2026, 9, 14));
    expect(screen.getByText('September 2026')).toBeTruthy();
  });

  it('jumps to a month in another year without selecting a day or losing the next step', async () => {
    const { onPick, onClose } = await renderPicker(day(2027, 9, 14));
    await fireEvent.press(screen.getByLabelText('September 2027, välj månad och år'));
    expect(screen.getByLabelText('September 2027').props.accessibilityState.selected).toBe(true);
    await fireEvent.press(screen.getByLabelText('Nästa år'));
    expect(screen.getByLabelText('Nästa år').props.accessibilityState.disabled).toBe(true);
    expect(screen.getByLabelText('Oktober 2028').props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByLabelText('Februari 2028'));
    expect(screen.getByLabelText(/^29 februari 2028,/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Nästa månad'));
    expect(screen.getByText('Mars 2028')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    expect(onPick).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText(/^1 mars 2028,/));
    expect(onPick).toHaveBeenCalledWith(day(2028, 3, 1));
  });

  it('keeps partially available months and honours the lower bound in the overview', async () => {
    await renderPicker(day(2026, 9, 14));
    await fireEvent.press(screen.getByLabelText(/välj månad och år/));
    await fireEvent.press(screen.getByLabelText('Föregående år'));
    expect(screen.getByLabelText('Föregående år').props.accessibilityState.disabled).toBe(true);
    expect(screen.getByLabelText('Augusti 2025').props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByLabelText('September 2025'));
    expect(screen.getByLabelText(/^13 september 2025,/).props.accessibilityState.disabled).toBe(true);
    expect(screen.getByLabelText(/^14 september 2025,/).props.accessibilityState.disabled).toBe(false);
  });

  it('Back leaves year browsing before dismissing the calendar', async () => {
    const { onPick, onClose } = await renderPicker(day(2026, 9, 14));
    await fireEvent.press(screen.getByLabelText('Nästa månad'));
    await fireEvent.press(screen.getByLabelText(/välj månad och år/));
    await fireEvent.press(screen.getByLabelText('Nästa år'));
    await fireEvent(first(hostsOfType('Modal'), 'modal'), 'requestClose');
    expect(screen.getByText('Oktober 2026')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    await fireEvent(first(hostsOfType('Modal'), 'modal'), 'requestClose');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('goes directly to today even while browsing a different year', async () => {
    const today = day(2026, 9, 14);
    const { onPick } = await renderPicker(day(2026, 10, 4), today);
    await fireEvent.press(screen.getByLabelText(/välj månad och år/));
    await fireEvent.press(screen.getByLabelText('Nästa år'));
    await fireEvent.press(screen.getByLabelText('I dag'));
    expect(onPick).toHaveBeenCalledWith(today);
  });

  it('gives each date its weekday and adjusted Hijri date independently of selection', async () => {
    const today = day(2026, 8, 1);
    await render(
      <DayPicker dayStart={day(2026, 8, 2)} todayStart={today} hijriOffset={1} onPick={jest.fn()} onClose={jest.fn()} />,
    );
    const current = screen.getByLabelText('1 augusti 2026, i dag');
    expect(current.props.accessibilityValue.text).toBe('lördag, 17 Ṣafar 1448');
    expect(current.props.accessibilityState.selected).toBe(false);
    expect(screen.getByLabelText('2 augusti 2026, i morgon').props.accessibilityState.selected).toBe(true);
  });

  it('rebuilds the open calendar with local midnights after a zone change', async () => {
    const original = getDisplayZone();
    try {
      const { onPick, onClose } = await renderPicker(day(2026, 9, 14));
      setDisplayZone('America/New_York');
      const local = day(2026, 9, 14);
      await screen.rerender(
        <DayPicker dayStart={local} todayStart={local} onPick={onPick} onClose={onClose} />,
      );
      await fireEvent.press(screen.getByRole('button', { name: /^3 september 2026/ }));
      expect(onPick).toHaveBeenCalledWith(day(2026, 9, 3));
    } finally {
      setDisplayZone(original);
    }
  });

  it('accepts a repeated day silently and ticks once for a different date', async () => {
    const { onPick } = await renderPicker(day(2026, 9, 14));
    const tick = jest.spyOn(haptics, 'hapticSelection');
    try {
      await fireEvent.press(screen.getByRole('button', { name: /^14 september 2026/ }));
      expect(tick).not.toHaveBeenCalled();
      await fireEvent.press(screen.getByRole('button', { name: /^15 september 2026/ }));
      expect(tick).toHaveBeenCalledTimes(1);
      expect(onPick).toHaveBeenCalledTimes(2);
    } finally {
      tick.mockRestore();
    }
  });

  it('hands back the picked day', async () => {
    const viewed = day(2026, 9, 14);
    const { onPick } = await renderPicker(viewed);

    await fireEvent.press(screen.getByRole('button', { name: /^3 september 2026/ }));

    expect(onPick).toHaveBeenCalledTimes(1);
    expect(first(first(onPick.mock.calls, 'onPick calls'), 'onPick arg')).toBe(day(2026, 9, 3));
  });

  // The spoken label anchors the number: "3" alone tells a screen-reader user nothing
  // about how far away it is, which is the one thing a day picker is for.
  it('speaks each day relative to today as well as by date', async () => {
    const today = day(2026, 9, 1);
    await renderPicker(today);
    expect(screen.getByRole('button', { name: '1 september 2026, i dag' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '2 september 2026, i morgon' })).toBeTruthy();
  });

  it('pages to the next and previous month', async () => {
    await renderPicker(day(2026, 9, 14));

    await fireEvent.press(screen.getByRole('button', { name: 'Nästa månad' }));
    expect(screen.getByText('Oktober 2026')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Föregående månad' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Föregående månad' }));
    expect(screen.getByText('Augusti 2026')).toBeTruthy();
  });

  // REGRESSION (found on an emulator, 2026-08-25): twelve quick taps on "Nästa månad"
  // paged TWO months. Every tap reached the handler — re-rendering the 42-cell sheet over
  // the open dock takes long enough that the taps landing during it are delivered together
  // once JS frees, and React batches them into one render, where every call read the same
  // committed month and asked for the same neighbour. Paging a year ahead (to find
  // Ramadan, say) is exactly what this pager is for.
  //
  // Each press in its own act() commits in between and hides it, which is why the presses
  // below share one.
  it('counts every tap in a batch, not just the last one', async () => {
    await renderPicker(day(2026, 8, 25));

    await act(async () => {
      for (let i = 0; i < 12; i++) {
        await fireEvent.press(screen.getByRole('button', { name: 'Nästa månad' }));
      }
    });
    expect(screen.getByText('Augusti 2027')).toBeTruthy();

    await act(async () => {
      for (let i = 0; i < 5; i++) {
        await fireEvent.press(screen.getByRole('button', { name: 'Föregående månad' }));
      }
    });
    expect(screen.getByText('Mars 2027')).toBeTruthy();
  });

  // A burst that runs past the rail stops AT it — and leaves no debt behind, so the next
  // tap back moves one month rather than unwinding an overshoot first.
  it('stops a batch at the rail instead of running past it', async () => {
    const today = day(2026, 8, 25);
    await renderPicker(today, today);

    await act(async () => {
      for (let i = 0; i < 24; i++) {
        await fireEvent.press(screen.getByRole('button', { name: 'Nästa månad' }));
      }
    });
    // +365 days from 25 Aug 2026 is 25 Aug 2027, so August 2027 is the last month with a
    // reachable day in it.
    expect(screen.getByText('Augusti 2027')).toBeTruthy();

    await act(async () => await fireEvent.press(screen.getByRole('button', { name: 'Föregående månad' })));
    expect(screen.getByText('Juli 2027')).toBeTruthy();
  });

  // The rails are ±365 days. A day outside them cannot be picked, and the pager stops
  // rather than letting the user wander into years where adhan's accuracy is a fiction.
  it('disables days and paging beyond the ±365-day rails', async () => {
    const today = day(2026, 9, 14);
    const lastMonth = monthGrid(addZoneDays(today, 365));
    await renderPicker(lastMonth.first, today);

    // The far rail falls inside this month, so paging forward is done.
    expect(
      screen.getByRole('button', { name: 'Nästa månad' }).props.accessibilityState.disabled,
    ).toBe(true);
    expect(
      screen.getByRole('button', { name: 'Föregående månad' }).props.accessibilityState.disabled,
    ).toBe(false);

    // ...and the days past it are inert.
    const beyond = zoneParts(addZoneDays(today, 366)).d;
    expect(
      screen.getByRole('button', { name: new RegExp(`^${beyond} `) }).props.accessibilityState
        .disabled,
    ).toBe(true);
  });

  it('dismisses through Android Back and the backdrop without changing the selected day', async () => {
    const { onPick, onClose } = await renderPicker(day(2026, 9, 14));
    await fireEvent(first(hostsOfType('Modal'), 'modal'), 'requestClose');
    await fireEvent.press(screen.getByTestId('calendar-backdrop', { includeHiddenElements: true }));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('closes without picking anything', async () => {
    const { onPick, onClose } = await renderPicker(day(2026, 9, 14));
    await fireEvent.press(screen.getByRole('button', { name: 'Stäng kalendern' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onPick).not.toHaveBeenCalled();
  });
});

describe('closing the month sheet', () => {
  // THE BUG THIS PINS: the dock unmounted the whole picker on close, Modal included, so the
  // sheet's exit fade and the backdrop vanished in one frame. The Modal must outlive its
  // content for the fade, then go; the sheet's content goes at once (its exit animation is
  // what plays), and nothing is left behind once the fade is over.
  it('keeps the modal up for the fade-out, then removes it', async () => {
    jest.useFakeTimers();
    try {
      const props = { dayStart: day(2026, 9, 14), todayStart: day(2026, 9, 14), onPick: jest.fn(), onClose: jest.fn() };
      const view = await render(<DayPicker open {...props} />);
      expect(hostsOfType('Modal')).toHaveLength(1);
      await view.rerender(<DayPicker open={false} {...props} />);
      expect(hostsOfType('Modal')).toHaveLength(1);
      expect(screen.queryByTestId('calendar-backdrop', { includeHiddenElements: true })).toBeNull();
      // Back during the fade must not close it a second time.
      await fireEvent(first(hostsOfType('Modal'), 'modal'), 'requestClose');
      expect(props.onClose).not.toHaveBeenCalled();
      await act(async () => { jest.advanceTimersByTime(1_000); });
      expect(hostsOfType('Modal')).toHaveLength(0);
      // And it opens again from closed.
      await view.rerender(<DayPicker open {...props} />);
      expect(screen.getByTestId('calendar-backdrop', { includeHiddenElements: true })).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('opens afresh, and stays, when it is opened again in the middle of the fade', async () => {
    jest.useFakeTimers();
    try {
      const props = { dayStart: day(2026, 9, 14), todayStart: day(2026, 9, 14), onPick: jest.fn(), onClose: jest.fn() };
      const view = await render(<DayPicker open {...props} />);
      await fireEvent.press(screen.getByRole('button', { name: 'Nästa månad' }));
      expect(screen.getByText('Oktober 2026')).toBeTruthy();
      await view.rerender(<DayPicker open={false} {...props} />);
      await act(async () => { jest.advanceTimersByTime(50); });
      await view.rerender(<DayPicker open {...props} />);
      await act(async () => { jest.advanceTimersByTime(1_000); });
      expect(hostsOfType('Modal')).toHaveLength(1);
      expect(screen.getByText('September 2026')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });
});

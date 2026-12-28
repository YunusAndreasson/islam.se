// The weather cards on their own: what they print, and that it has room.
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet, useWindowDimensions } from 'react-native';

import type { HilalWatch } from '@/lib/moon/hilal-watch';
import { computePrayerTimes } from '@/lib/prayer-times';
import { DEFAULT_SETTINGS } from '@/lib/settings/types';
import { type Forecast, HOUR, type Weather } from '@/lib/weather/forecast';

import { HilalSkyRow, Readings } from './cards';
import { DayStrip } from './DayStrip';
import { Outlook } from './Outlook';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(),
}));

// Thursday 17 December 2026, 09:00 in Stockholm.
const NOW = Date.UTC(2026, 11, 17, 8);
const STOCKHOLM = { latitude: 59.3293, longitude: 18.0686 };
const DRY: Weather = { icon: 'cloudy', condition: 'Mulet', code: 6, temperature: 3, probability: 0, wind: 4, gust: 6, direction: 225, cloud: 8 };

function sized(width: number, fontScale: number) {
  jest.mocked(useWindowDimensions).mockReturnValue({ width, height: 800, scale: 2, fontScale });
}
beforeEach(() => { sized(411, 1); });

const box = (node: { props: Record<string, unknown> }) => StyleSheet.flatten(node.props.style as object) as Record<string, number>;

describe('the day strip', () => {
  /** Coldest at 19:00, an hour from the axis's »18«. */
  const forecast = (over: Partial<Weather>): NonNullable<Forecast> => {
    const at = (time: number) => ({ ...DRY, ...over, temperature: -11 + Math.min(8, Math.abs(Math.round((time - NOW) / HOUR) - 10)) });
    return { at, journey: at, days: [], created: NOW, start: NOW };
  };
  it.each<[string, number, Partial<Weather>]>([
    ['dry', 1, {}], ['dry, at larger text', 1.5, {}], ['wet', 1, { probability: 80, amount: 4 }],
  ])('keeps the lowest temperature clear of the clock under it: %s', async (_, fontScale, over) => {
    sized(411, fontScale);
    await render(
      <DayStrip forecast={forecast(over)} point={STOCKHOLM} now={NOW} origin={null} selected={null} onSelect={() => {}} next={null}
        days={[computePrayerTimes(STOCKHOLM, new Date(NOW), DEFAULT_SETTINGS)]} />,
    );
    await fireEvent(screen.getByTestId('day-strip'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 379, height: 0 } } });
    const lowest = box(screen.getByText('−11°').parent!);
    const clock = box(screen.getByText('18'));
    // They share the width, so the height must keep them apart, with the bars between when it is wet.
    expect(Math.abs(lowest.left! - clock.left!)).toBeLessThan(40);
    expect(clock.top! - lowest.top!).toBeGreaterThanOrEqual(18 * fontScale + (over.amount ? 20 : 0));
    expect(box(screen.getByRole('adjustable')).height).toBeGreaterThanOrEqual(clock.top! + 11 * fontScale);
  });
});

// A press reports its x from the view it lands on. Everything written on the strip must let the
// touch through to the strip itself, or a tap on a label reads as one at the far left.
it('lets a tap on a label land on the hour under it', async () => {
  const flat = { ...DRY };
  await render(
    <DayStrip forecast={{ at: () => flat, journey: () => flat, days: [], created: NOW, start: NOW }} point={STOCKHOLM} now={NOW}
      origin={null} selected={null} onSelect={() => {}} next={null} days={[computePrayerTimes(STOCKHOLM, new Date(NOW), DEFAULT_SETTINGS)]} />,
  );
  await fireEvent(screen.getByTestId('day-strip'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 379, height: 0 } } });
  const strip = screen.getByRole('adjustable');
  for (const text of within(strip).getAllByText(/./)) {
    let view = text;
    while (view.parent && view.parent !== strip) view = view.parent;
    expect(view.props.pointerEvents).toBe('none');
  }
});

// The canvas always draws from left to right. In Arabic `left` means right to everything outside it.
it('writes its labels from the left in every language', async () => {
  const flat = { ...DRY };
  await render(
    <DayStrip forecast={{ at: () => flat, journey: () => flat, days: [], created: NOW, start: NOW }} point={STOCKHOLM} now={NOW}
      origin={null} selected={null} onSelect={() => {}} next={null} days={[computePrayerTimes(STOCKHOLM, new Date(NOW), DEFAULT_SETTINGS)]} />,
  );
  await fireEvent(screen.getByTestId('day-strip'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 379, height: 0 } } });
  expect(screen.getByText('Nu').parent).toHaveStyle({ direction: 'ltr' });
});

describe('the days ahead', () => {
  const friday = { start: Date.UTC(2026, 11, 17, 23), low: -5, high: -1, icon: 'rain' as const, condition: 'Regn', code: 19, probability: 70 };
  it.each([[411, 1], [360, 1], [320, 1.5], [320, 2]])('never cuts the time of Jumuʿah at %i dp and text size %d', async (width, fontScale) => {
    sized(width, fontScale);
    await render(<Outlook days={[friday]} hijriOffset={0} jumuah={() => '11:44 · −11°'} />);
    const note = screen.getByText('Jumuʿah 11:44 · −11°');
    expect(note.props.numberOfLines).toBeUndefined();
    // Straight in the row, not in the column the day's name shares with the figures.
    expect(note.parent!.props.accessibilityLabel).toMatch(/^fredag 18\u00a0dec\., Jumuʿah/);
  });
});

describe('the crescent row', () => {
  const at = Date.UTC(2026, 11, 17, 15);
  const watch = (band: string, sought: boolean) =>
    ({ sought, evening: { kind: 'evaluated', verdict: { band } } }) as unknown as HilalWatch;
  it('says when only binoculars will do, as the Moon screen does', async () => {
    const view = await render(<HilalSkyRow watch={watch('optical', false)} sky={{ at, sky: 'klar himmel' }} now={NOW} />);
    expect(screen.getByText('Nymånen kan ses med kikare i kväll')).toBeTruthy();
    await view.rerender(<HilalSkyRow watch={watch('naked', false)} sky={{ at, sky: 'klar himmel' }} now={NOW} />);
    expect(screen.getByText('Nymånen kan ses i kväll')).toBeTruthy();
    await view.rerender(<HilalSkyRow watch={watch('optical', true)} sky={{ at, sky: 'klar himmel' }} now={NOW} />);
    expect(screen.getByText('Nymånen söks med kikare i kväll')).toBeTruthy();
  });
});

it('writes its labels as every other card does, not in capitals', async () => {
  await render(<Readings weather={DRY} />);
  for (const label of ['Vind', 'Nederbörd']) expect(StyleSheet.flatten(screen.getByText(label).props.style)).not.toHaveProperty('textTransform');
});

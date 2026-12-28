// The picker's one non-obvious behaviour: what the list is ordered by before anyone searches.
//
// PLACES is sorted by population, so a user who picked anything outside the handful of
// biggest places had their selection rendered hundreds of rows below the fold. Opening the
// list there instead showed neighbours by population, which no reader can predict (Kiruna
// sat between Vallentuna and Trelleborg). With a chosen place the list starts from it.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, FlatList, Platform, StyleSheet, useWindowDimensions } from 'react-native';

import * as haptics from '@/lib/haptics';
import { PlacePicker } from './PlacePicker';
import { PLACES } from '@/lib/places/data';
import { at } from '@/test-utils/at';
import { oneOfType } from '@/test-utils/rendered';

// Deep enough into the population-sorted list that it can only be on screen because the
// list starts from it — not because it happened to fall in the first window.
const DEEP = at(PLACES, 300, 'PLACES');

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true, default: jest.fn(),
}));

describe('PlacePicker', () => {
  afterEach(() => { jest.restoreAllMocks(); });

  beforeEach(() => {
    jest.mocked(useWindowDimensions).mockReturnValue({
      width: 411, height: 914, scale: 2.625, fontScale: 1,
    });
  });

  it('reserves separate targets for typing and clearing a search', async () => {
    await render(<PlacePicker selected={null} onPick={jest.fn()} />);
    const field = screen.getByLabelText('Sök ort eller län');
    const target = Platform.OS === 'android' ? 48 : 44;
    expect(StyleSheet.flatten(field.props.style).minHeight).toBeGreaterThanOrEqual(target);
    await fireEvent.changeText(field, 'Ume');
    const clear = screen.getByRole('button', { name: 'Rensa sökning' });
    expect(StyleSheet.flatten(clear.props.style)).toMatchObject({ height: target, width: target });
    await fireEvent.press(clear);
    expect(screen.getByLabelText('Sök ort eller län').props.value).toBe('');
  });

  it.each(['Åre', 'Ås', 'Sala', 'Berg', 'Vik', 'Umeå'])('ranks %s above partial and county matches', async name => {
    await render(<PlacePicker selected={null} onPick={jest.fn()} />);
    const input = screen.getByLabelText('Sök ort eller län');
    await fireEvent.changeText(input, name);
    const matches = PLACES.filter(p => p.name === name);
    expect(oneOfType(FlatList, 'place list').props.data.slice(0, matches.length)).toEqual(matches);
    await fireEvent.changeText(input, name.normalize('NFD').replace(/\p{M}/gu, ''));
    expect(oneOfType(FlatList, 'place list').props.data[0].name).toBe(name);
  });

  it.each([{ width: 320, fontScale: 1 }, { width: 411, fontScale: 2 }])(
    'keeps a deep selection reachable with measured rows at %j',
    async ({ width, fontScale }) => {
      jest.mocked(useWindowDimensions).mockReturnValue({
        width, height: 711, scale: 2.625, fontScale,
      });
      const onPick = jest.fn();
      await render(
        <PlacePicker
          selected={{ name: DEEP.name, latitude: DEEP.lat, longitude: DEEP.lon }}
          onPick={onPick}
        />,
      );

      const list = oneOfType(FlatList, 'place list');
      const tick = jest.spyOn(haptics, 'hapticSelection');
      await fireEvent.press(screen.getByText(DEEP.name));
      expect(onPick).toHaveBeenCalledWith(DEEP);
      expect(tick).not.toHaveBeenCalled();
      expect(list.props.data[0]).toBe(DEEP);
      expect(list.props.getItemLayout).toBeUndefined();

      await fireEvent.changeText(screen.getByLabelText('Sök ort eller län'), 'Skanor');
      expect(screen.queryByText(DEEP.name)).toBeNull();
      await fireEvent.press(screen.getByLabelText('Skanör med Falsterbo, Skåne län'));
      expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ name: 'Skanör med Falsterbo' }));

      expect(tick).toHaveBeenCalledTimes(1);
      await fireEvent.press(screen.getByLabelText('Rensa sökning'));
      expect(screen.getByText(DEEP.name)).toBeTruthy();
    },
  );

  it('picks the sole result from the keyboard and leaves ambiguous or stale input alone', async () => {
    const onPick = jest.fn();
    await render(<PlacePicker onPick={onPick} selected={null} />);
    const input = screen.getByLabelText('Sök ort eller län');
    for (const text of ['', 'Skåne', 'zzz123']) {
      await fireEvent.changeText(input, text);
      await fireEvent(input, 'submitEditing', { nativeEvent: { text } });
    }
    await fireEvent.changeText(input, 'Skanor');
    // A keyboard can finalize its composition just before the submit reaches JS.
    await fireEvent(input, 'submitEditing', { nativeEvent: { text: 'Skåne' } });
    expect(onPick).not.toHaveBeenCalled();
    await fireEvent(input, 'submitEditing', { nativeEvent: { text: 'Skanor' } });
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ name: 'Skanör med Falsterbo' }));
  });

  it('starts from the chosen place and goes outwards', async () => {
    const kiruna = PLACES.find((p) => p.name === 'Kiruna')!;
    await render(
      <PlacePicker selected={{ name: 'Kiruna', latitude: kiruna.lat, longitude: kiruna.lon }} onPick={jest.fn()} />,
    );
    expect(screen.getAllByRole('button').slice(0, 3).map((row) => row.props.accessibilityLabel)).toEqual([
      'Kiruna, Norrbottens län', 'Jukkasjärvi, Norrbottens län', 'Svappavaara, Norrbottens län',
    ]);
    expect(screen.getByText(/orter i Sverige, närmast Kiruna först$/)).toBeTruthy();
  });

  it('keeps the largest towns first on the first run, whatever town it fell back to', async () => {
    await render(
      <PlacePicker plain selected={{ name: DEEP.name, latitude: DEEP.lat, longitude: DEEP.lon }} onPick={jest.fn()} />,
    );
    expect(oneOfType(FlatList, 'place list').props.data).toBe(PLACES);
    expect(screen.queryByText(/orter i Sverige/)).toBeNull();
  });

  it('says what to try when nothing matches, in place of a count, and once the typing rests', async () => {
    jest.useFakeTimers();
    try {
      const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockImplementation(() => {});
      await render(<PlacePicker selected={null} onPick={jest.fn()} />);
      const input = screen.getByLabelText('Sök ort eller län');
      await fireEvent.changeText(input, 'zz');
      await fireEvent.changeText(input, 'zzz');
      const empty = 'Hittar ingen ort som heter så. Prova en större ort i närheten.';
      expect(screen.getByText(empty).props.accessibilityLiveRegion).toBe('polite');
      expect(screen.queryByText(/träff/)).toBeNull();
      expect(say).not.toHaveBeenCalled();
      await act(async () => { jest.advanceTimersByTime(500); });
      expect(say.mock.calls.map(([text]) => text)).toEqual([empty]);
    } finally {
      jest.useRealTimers();
    }
  });

  it('opens at the top when nothing has been chosen yet', async () => {
    await render(<PlacePicker selected={null} onPick={jest.fn()} />);

    // The introduction renders this picker with no prior selection, so "no selection" must
    // stay the plain first-run list rather than an arbitrary scroll position.
    expect(screen.getByText(PLACES[0].name)).toBeTruthy();
  });

  it.each([
    { width: 411, fontScale: 1 },
    { width: 320, fontScale: 1 },
    { width: 411, fontScale: 2 },
  ])('starts each search and cleared result list at the top at %j', async ({ width, fontScale }) => {
    jest.mocked(useWindowDimensions).mockReturnValue({
      width, height: 914, scale: 2.625, fontScale,
    });
    // The native viewport cannot be measured by the renderer. Observe the native
    // scroll command instead: replacing data alone preserves the previous offset.
    const scrollToOffset = jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => {});
    await render(
      <PlacePicker
        selected={{ name: DEEP.name, latitude: DEEP.lat, longitude: DEEP.lon }}
        onPick={jest.fn()}
      />,
    );
    expect(scrollToOffset).not.toHaveBeenCalled();
    expect(screen.getByText(DEEP.name)).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Sök ort eller län'), 'Stockholm');
    expect(scrollToOffset).toHaveBeenCalledTimes(1);
    expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 0, animated: false });
    expect(oneOfType(FlatList).props.data[0].name).toBe('Stockholm');

    await fireEvent.changeText(screen.getByLabelText('Sök ort eller län'), 'Malmö');
    expect(scrollToOffset).toHaveBeenCalledTimes(2);
    expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 0, animated: false });

    await fireEvent.press(screen.getByLabelText('Rensa sökning'));
    expect(scrollToOffset).toHaveBeenCalledTimes(3);
    expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 0, animated: false });
  });
});

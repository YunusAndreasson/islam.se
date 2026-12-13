// The picker's one non-obvious behaviour: it opens on the city you already chose.
//
// PLACES is sorted by population, so a user who picked anything outside the handful of
// biggest places had their selection — tinted row, check mark — rendered hundreds of rows
// below the fold. The state was drawn correctly and was simply unreachable: nothing on
// screen said where it was, and the list always opened on Stockholm. `initialScrollIndex`
// is what closes that, and it is only exact because getItemLayout gives the list a real
// row pitch to count in, so both belong to this one behaviour.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { FlatList, Platform, StyleSheet, useWindowDimensions } from 'react-native';

import * as haptics from '@/lib/haptics';
import { PlacePicker } from './PlacePicker';
import { PLACES } from '@/lib/places/data';
import { at } from '@/test-utils/at';
import { oneOfType } from '@/test-utils/rendered';

// Deep enough into the population-sorted list that it can only be on screen because the
// list opened there — not because it happened to fall in the first window.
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
    const field = screen.getByLabelText('Sök stad');
    const target = Platform.OS === 'android' ? 48 : 44;
    expect(StyleSheet.flatten(field.props.style).minHeight).toBeGreaterThanOrEqual(target);
    await fireEvent.changeText(field, 'Ume');
    const clear = screen.getByRole('button', { name: 'Rensa sökning' });
    expect(StyleSheet.flatten(clear.props.style)).toMatchObject({ height: target, width: target });
    await fireEvent.press(clear);
    expect(screen.getByLabelText('Sök stad').props.value).toBe('');
  });

  it.each(['Åre', 'Ås', 'Sala', 'Berg', 'Vik', 'Umeå'])('ranks %s above partial and county matches', async name => {
    await render(<PlacePicker selected={null} onPick={jest.fn()} />);
    const input = screen.getByLabelText('Sök stad');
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
      expect(list.props.initialScrollIndex).toBeUndefined();

      await fireEvent.changeText(screen.getByLabelText('Sök stad'), 'Skanor');
      expect(screen.queryByText(DEEP.name)).toBeNull();
      await fireEvent.press(screen.getByLabelText('Skanör med Falsterbo, Skåne'));
      expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ name: 'Skanör med Falsterbo' }));

      expect(tick).toHaveBeenCalledTimes(1);
      await fireEvent.press(screen.getByLabelText('Rensa sökning'));
      expect(screen.getByText(DEEP.name)).toBeTruthy();
    },
  );

  it('picks the sole result from the keyboard and leaves ambiguous or stale input alone', async () => {
    const onPick = jest.fn();
    await render(<PlacePicker onPick={onPick} selected={null} />);
    const input = screen.getByLabelText('Sök stad');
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

  it('opens on the already-chosen city instead of the top of the list', async () => {
    await render(
      <PlacePicker
        selected={{ name: DEEP.name, latitude: DEEP.lat, longitude: DEEP.lon }}
        onPick={jest.fn()}
      />,
    );

    expect(screen.getByText(DEEP.name)).toBeTruthy();
    // The tell that it really scrolled rather than merely rendering more rows: the top of
    // the list is outside the mounted window. If this ever starts passing with the chosen
    // city also absent, the assertion above is the one that still means something.
    expect(screen.queryByText(PLACES[0].name)).toBeNull();
  });

  it('opens at the top when nothing has been chosen yet', async () => {
    await render(<PlacePicker selected={null} onPick={jest.fn()} />);

    // The introduction renders this picker with no prior selection, so "no selection" must
    // stay the plain first-run list rather than an arbitrary scroll position.
    expect(screen.getByText(PLACES[0].name)).toBeTruthy();
  });

  it('drops the initial index when search replaces the full data set', async () => {
    const selected = at(PLACES, 7, 'PLACES');
    await render(
      <PlacePicker
        selected={{ name: selected.name, latitude: selected.lat, longitude: selected.lon }}
        onPick={jest.fn()}
      />,
    );

    expect(oneOfType(FlatList, 'place list').props.initialScrollIndex).toBe(7);

    await fireEvent.changeText(screen.getByLabelText('Sök stad'), DEEP.name);

    expect(oneOfType(FlatList, 'place list').props.initialScrollIndex).toBeUndefined();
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

    await fireEvent.changeText(screen.getByLabelText('Sök stad'), 'Stockholm');
    expect(scrollToOffset).toHaveBeenCalledTimes(1);
    expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 0, animated: false });
    expect(oneOfType(FlatList).props.data[0].name).toBe('Stockholm');

    await fireEvent.changeText(screen.getByLabelText('Sök stad'), 'Malmö');
    expect(scrollToOffset).toHaveBeenCalledTimes(2);
    expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 0, animated: false });

    await fireEvent.press(screen.getByLabelText('Rensa sökning'));
    expect(scrollToOffset).toHaveBeenCalledTimes(3);
    expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 0, animated: false });
  });
});

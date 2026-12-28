import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, StyleSheet } from 'react-native';

import type { MoonNote } from '@/lib/moon/readout';
import { lightPalette } from '@/theme/tokens';

import { MoonAlmanacSheet } from './MoonAlmanacSheet';

const note = (section: MoonNote['section'], text: string): MoonNote =>
  ({ moon: 0.5, waxing: true, tier: 'almanac', section, text });

afterEach(() => { jest.restoreAllMocks(); });

describe('MoonAlmanacSheet', () => {
  const show = (onClose = jest.fn()) => render(
    <MoonAlmanacSheet
      notes={[
        note('Kommande', 'Fullmåne 28 aug. · nymåne 11 sep.'),
        note('I dag', 'Upp 10:12 · ner 18:40'),
      ]}
      facts="73 % belyst"
      onAction={jest.fn()}
      onClose={onClose}
      c={lightPalette}
    />,
  );

  it('prints the sections in the almanac’s order, each under a heading of its own', async () => {
    await show();
    expect(screen.getAllByRole('header').map((h) => h.children[0])).toEqual(['Månens detaljer', 'Fas', 'I dag', 'Kommande']);
  });

  it('is held inside the room under the header, however long the list', async () => {
    await show();
    const frame = screen.getByTestId('almanac-frame');
    expect(StyleSheet.flatten(frame.props.style)).toMatchObject({ position: 'absolute', top: 0, bottom: 0 });
    const card = screen.getByText('Månens detaljer').parent!;
    expect(StyleSheet.flatten(card.props.style)).toMatchObject({ flexShrink: 1 });
  });

  it('takes a screen reader’s focus when it opens, and closes on its escape gesture', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
    const onClose = jest.fn();
    await show(onClose);
    await waitFor(() => expect(focus).toHaveBeenCalledWith(expect.anything(), 'focus'));
    await fireEvent(screen.root!, 'accessibilityEscape');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

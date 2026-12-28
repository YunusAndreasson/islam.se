// The −/value/+ row behind the per-prayer minute adjustments and the Hijri day offset.
//
// REGRESSION (found on an emulator, 2026-08-25): ten quick taps on "Öka Fajr" moved the
// offset FOUR minutes. Every tap reached the handler — writing a setting rebuilds the
// screen's live prayer preview, so the taps that land during that work are delivered
// together the moment JS frees up and React batches them into one render. The old
// `clamp(value + delta)` read the same `value` prop for every call in the batch, so a
// burst of four taps moved the number by one.
//
// Anything that steps a number off a prop has this shape, which is why the tests below
// press repeatedly INSIDE one act() — a press per act() commits in between and hides it.
import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet } from 'react-native';

import { Stepper } from './Stepper';

/** A parent that owns the value the way the settings screens do. */
function Controlled({
  initial = 0,
  min,
  max,
  onChange,
}: {
  initial?: number;
  min?: number;
  max?: number;
  onChange?: (value: number) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <Stepper
      label="Fajr"
      value={value}
      min={min}
      max={max}
      onChange={(next) => {
        onChange?.(next);
        setValue(next);
      }}
    />
  );
}

describe('Android Stepper', () => {
  const original = Platform.OS;
  beforeAll(() => { Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' }); });
  afterAll(() => { Object.defineProperty(Platform, 'OS', { configurable: true, value: original }); });

  it('reserves the platform tap target for both buttons and the adjustable value', async () => {
    await render(<Controlled />);
    const target = Platform.OS === 'android' ? 48 : 44;
    for (const button of screen.getAllByRole('button')) {
      const style = StyleSheet.flatten(button.props.style);
      expect(style.width).toBeGreaterThanOrEqual(target);
      expect(style.height).toBeGreaterThanOrEqual(target);
    }
    expect(StyleSheet.flatten(screen.getByRole('adjustable').props.style).minHeight).toBeGreaterThanOrEqual(target);
  });

  it('counts every tap in a batch, not just the last one', async () => {
    await render(<Controlled />);
    const plus = screen.getByLabelText('Öka Fajr');

    await act(async () => {
      await fireEvent.press(plus);
      await fireEvent.press(plus);
      await fireEvent.press(plus);
    });

    expect(screen.getByText('3')).toBeTruthy();
  });

  it('keeps counting across batches, in both directions', async () => {
    await render(<Controlled />);
    const plus = screen.getByLabelText('Öka Fajr');
    const minus = screen.getByLabelText('Minska Fajr');

    await act(async () => {
      await fireEvent.press(plus);
      await fireEvent.press(plus);
    });
    await act(async () => {
      await fireEvent.press(plus);
    });
    expect(screen.getByText('3')).toBeTruthy();

    await act(async () => {
      await fireEvent.press(minus);
      await fireEvent.press(minus);
    });
    expect(screen.getByText('1')).toBeTruthy();

    // Mixed directions inside one batch cancel exactly rather than both being lost.
    await act(async () => {
      await fireEvent.press(plus);
      await fireEvent.press(minus);
    });
    expect(screen.getByText('1')).toBeTruthy();
  });

  it('clamps a burst at the limit and steps straight back off it', async () => {
    const onChange = jest.fn<(value: number) => void>();
    await render(<Controlled min={0} max={3} onChange={onChange} />);
    const plus = screen.getByLabelText('Öka Fajr');
    const minus = screen.getByLabelText('Minska Fajr');

    await act(async () => {
      for (let i = 0; i < 6; i++) await fireEvent.press(plus);
    });
    expect(screen.getByText('3')).toBeTruthy();
    // No "debt" left behind by the three taps that hit the rail: one tap back is 2, not a
    // silent walk down from 6.
    await fireEvent.press(minus);
    expect(screen.getByText('2')).toBeTruthy();
    expect(onChange).toHaveBeenLastCalledWith(2);
  });

  it('adjusts the focused value in its configured units and stops at either limit', async () => {
    const onChange = jest.fn<(value: number) => void>();
    function Minutes() {
      const [value, setValue] = useState(0);
      return <Stepper label="Fajr" value={value} min={0} max={10} step={5}
        format={(n) => `${n} min`} onChange={(n) => { setValue(n); onChange(n); }} />;
    }
    await render(<Minutes />);
    const value = screen.getByRole('adjustable', { name: 'Fajr' });
    const adjust = (actionName: string) => fireEvent(value, 'accessibilityAction', { nativeEvent: { actionName } });
    await adjust('decrement');
    await adjust('increment');
    expect(value).toHaveAccessibilityValue({ text: '5 min', now: 5, min: 0, max: 10 });
    await adjust('increment');
    await adjust('increment');
    await adjust('decrement');
    expect(onChange.mock.calls).toEqual([[5], [10], [5]]);
  });

  // "Återställ" puts the value back to where the tap started, from outside the control.
  it.each([['Öka', 1], ['Minska', -1]] as const)('%s counts from the reset value, not from the tap before it', async (verb, step) => {
    const onChange = jest.fn<(value: number) => void>();
    function Resettable() {
      const [value, setValue] = useState(0);
      return <>
        <Stepper label="Fajr" value={value} onChange={(n) => { onChange(n); setValue(n); }} />
        <Pressable testID="reset" onPress={() => setValue(0)} />
      </>;
    }
    await render(<Resettable />);
    await fireEvent.press(screen.getByLabelText('Öka Fajr'));
    await fireEvent.press(screen.getByTestId('reset'));
    await fireEvent.press(screen.getByLabelText(`${verb} Fajr`));
    expect(onChange.mock.calls).toEqual([[1], [step]]);
  });

  it('reports the value it is showing to a screen reader', async () => {
    await render(<Controlled initial={5} />);
    // The number lives in its own Text node, so the row has to carry it — pressing "Öka
    // Fajr" otherwise changes something nothing announces.
    expect(screen.getByLabelText('Fajr')).toHaveAccessibilityValue({ text: '5' });
  });
});

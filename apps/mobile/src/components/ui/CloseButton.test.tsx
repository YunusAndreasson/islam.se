import { expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { useNavMetrics } from '@/components/nav/metrics';
import { CloseButton } from './CloseButton';

jest.mock('@/components/nav/metrics', () => {
  const metrics = jest.requireActual<typeof import('@/components/nav/metrics')>('@/components/nav/metrics');
  return { ...metrics, useNavMetrics: jest.fn(metrics.useNavMetrics) };
});

it('keeps a fixed accessible target independently of the map controls', async () => {
  const close = jest.fn();
  await render(<CloseButton onPress={close} />);
  const button = screen.getByRole('button', { name: 'Stäng' });
  expect(StyleSheet.flatten(button.props.style)).toMatchObject({ width: 48, height: 48 });
  await fireEvent.press(button);
  expect(close).toHaveBeenCalledTimes(1);
  expect(useNavMetrics).not.toHaveBeenCalled();
});

import { expect, it, jest } from '@jest/globals';
import { render } from '@testing-library/react-native';
import { router, Stack } from 'expo-router';

import { ModalHeader } from '@/components/ui/ModalHeader';
import { SettingsHeader } from './SettingsHeader';

jest.mock('@/components/ui/GlassSurface', () => ({ LIQUID_GLASS: true }));

it('uses a single native close item on Liquid Glass and handles direct links', async () => {
  const screen = jest.spyOn(Stack, 'Screen');
  try {
    await render(<SettingsHeader title="Inställningar" root />);
    const options = screen.mock.lastCall?.[0].options;
    if (!options || typeof options === 'function') throw new Error('Missing header options');
    expect(options.headerRight).toBeUndefined();
    const items = options.unstable_headerRightItems?.({ canGoBack: false });
    expect(items).toMatchObject([{
      type: 'button', accessibilityLabel: 'Stäng', icon: { type: 'sfSymbol', name: 'xmark' },
    }]);
    const button = items?.[0];
    if (button?.type !== 'button') throw new Error('Missing close button');
    jest.mocked(router.canGoBack).mockReturnValueOnce(false);
    button.onPress();
    expect(router.replace).toHaveBeenCalledWith('/bonetider');
  } finally {
    screen.mockRestore();
  }
});

it('removes the native close item while the Moon almanac owns dismissal', async () => {
  const screen = jest.spyOn(Stack, 'Screen');
  try {
    await render(<ModalHeader title="Månen" covered />);
    const options = screen.mock.lastCall?.[0].options;
    if (!options || typeof options === 'function') throw new Error('Missing header options');
    expect(options.headerShown).toBe(true);
    expect(options.headerBackVisible).toBe(false);
    expect(options.unstable_headerRightItems?.({ canGoBack: false })).toEqual([]);
  } finally {
    screen.mockRestore();
  }
});

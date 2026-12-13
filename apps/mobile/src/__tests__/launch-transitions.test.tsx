import { expect, it, jest } from '@jest/globals';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { Stack, ThemeProvider } from 'expo-router';
import type { ComponentProps, ReactElement, ReactNode } from 'react';
import { Platform, StyleSheet } from 'react-native';

import RootLayout from '@/app/_layout';
import SettingsLayout from '@/app/(settings)/_layout';
import { saveSettings, SETTINGS_STORAGE_KEY } from '@/lib/settings/store';
import { DEFAULT_SETTINGS } from '@/lib/settings/types';
import { storage } from '@/lib/storage';
import { darkPalette } from '@/theme/tokens';

jest.mock('expo-router', () => ({
  DefaultTheme: { dark: false, colors: {} },
  DarkTheme: { dark: true, colors: {} },
  ThemeProvider: jest.fn(({ children }: { children: ReactNode }) => children),
  Stack: Object.assign(jest.fn(() => null), { Screen: () => null }),
  usePathname: () => '/qibla',
  useSegments: () => ['qibla'],
}));

type StackProps = ComponentProps<typeof Stack>;
type ScreenProps = ComponentProps<typeof Stack.Screen>;

function stackProps() {
  const call = jest.mocked(Stack).mock.lastCall;
  if (!call) throw new Error('The root stack did not render');
  return call[0];
}

function animationFor(name: string) {
  const { children, screenOptions } = stackProps();
  const options = (children as ReactElement<ScreenProps>[]).find((child) => child.props.name === name)?.props.options;
  if (typeof options === 'function' || typeof screenOptions === 'function') {
    throw new Error('Expected static screen options');
  }
  return options?.animation ?? screenOptions?.animation;
}

it('suppresses cold entrances and restores in-app animations after the focused screen appears', async () => {
  await render(<RootLayout />);
  const { screenListeners } = stackProps();
  if (typeof screenListeners !== 'function') throw new Error('Missing launch transition listener');

  // Native Stack reports appearance for the anchor as well as the linked route.
  type ListenerArgs = Parameters<Extract<NonNullable<StackProps['screenListeners']>, (...args: never[]) => unknown>>[0];
  const transitionEnd = (focused: boolean, closing: boolean) => {
    const listeners = screenListeners({ navigation: { isFocused: () => focused } } as ListenerArgs);
    listeners.transitionEnd?.({ type: 'transitionEnd', target: 'screen', data: { closing } });
  };

  expect(animationFor('qibla')).toBe('none');
  expect(animationFor('(settings)')).toBe('none');
  expect(animationFor('sok-plats')).toBe('none');
  expect(animationFor('valkommen')).toBe('none');

  await act(() => {
    transitionEnd(false, false);
    transitionEnd(true, true);
  });
  expect(animationFor('qibla')).toBe('none');

  await act(() => transitionEnd(true, false));

  expect(animationFor('qibla')).toBe('default');
  expect(animationFor('(settings)')).toBe('default');
  expect(animationFor('sok-plats')).toBe('default');
  expect(animationFor('valkommen')).toBe('fade');
  expect(animationFor('index')).toBe('none');
  expect(animationFor('bonetider')).toBe('none');
});

it('presents Search and Settings as matching native modal screens', async () => {
  await render(<RootLayout />);
  const { children, screenOptions } = stackProps();
  expect(screenOptions).toMatchObject({ headerShown: false });
  for (const name of ['sok-plats', '(settings)']) {
    const route = (children as ReactElement<ScreenProps>[]).find((child) => child.props.name === name);
    expect(route?.props.options).toEqual({ presentation: 'modal' });
  }
});

it('keeps the native navigation background and root screens on the saved theme', async () => {
  await saveSettings({ ...DEFAULT_SETTINGS, theme: 'dark' });
  try {
    await render(<RootLayout />);
    await waitFor(() => {
      expect(jest.mocked(ThemeProvider).mock.lastCall?.[0].value).toMatchObject({
        dark: true,
        colors: { background: darkPalette.paper, card: darkPalette.paper },
      });
      expect(stackProps().screenOptions).toMatchObject({
        contentStyle: { backgroundColor: darkPalette.paper },
      });
    });
  } finally {
    await storage.removeItem(SETTINGS_STORAGE_KEY);
  }
});

it.each([
  ['android', 'slide_from_right'],
  ['ios', 'default'],
] as const)('keeps the top inset outside moving Settings pages on %s', async (os, animation) => {
  const descriptor = Object.getOwnPropertyDescriptor(Platform, 'OS')!;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: os });
  try {
    await render(<SettingsLayout />);
    const inset = screen.container.queryAll(node => node.props.edges?.includes('top'));
    expect(inset).toHaveLength(1);
    const { backgroundColor } = StyleSheet.flatten(inset[0]!.props.style);
    expect(backgroundColor).toBeTruthy();
    expect(stackProps().screenOptions).toMatchObject({
      headerShown: false, animation, contentStyle: { backgroundColor },
    });
  } finally {
    Object.defineProperty(Platform, 'OS', descriptor);
  }
});

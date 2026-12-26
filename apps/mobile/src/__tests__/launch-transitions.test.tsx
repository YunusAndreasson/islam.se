import { expect, it, jest } from '@jest/globals';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { Stack, ThemeProvider } from 'expo-router';
import type { ComponentProps, ReactElement, ReactNode } from 'react';
import { Dimensions, Platform } from 'react-native';

import RootLayout from '@/app/_layout';
import SettingsLayout from '@/app/(settings)/_layout';
import { saveSettings, SETTINGS_STORAGE_KEY } from '@/lib/settings/store';
import { DEFAULT_SETTINGS } from '@/lib/settings/types';
import { storage } from '@/lib/storage';
import { darkPalette } from '@/theme/tokens';

jest.mock('@/lib/fajr-alarm', () => ({
  ...jest.requireActual<typeof import('@/lib/fajr-alarm')>('@/lib/fajr-alarm'),
  alarmKit: { authorize: jest.fn() },
}));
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

  await act(() => {
    transitionEnd(false, false);
    transitionEnd(true, true);
  });
  expect(animationFor('qibla')).toBe('none');

  await act(() => transitionEnd(true, false));

  expect(animationFor('qibla')).toBe('default');
  expect(animationFor('(settings)')).toBe('default');
  expect(animationFor('sok-plats')).toBe('default');
  expect(animationFor('index')).toBe('none');
  expect(animationFor('bonetider')).toBe('none');
});

it('presents Settings as a modal whose own stack draws the header, and reserves it on the other sheets', async () => {
  await render(<RootLayout />);
  const { children, screenOptions } = stackProps();
  expect(screenOptions).toMatchObject({ headerShown: false });
  const optionsFor = (name: string) =>
    (children as ReactElement<ScreenProps>[]).find((child) => child.props.name === name)?.props.options;
  expect(optionsFor('(settings)')).toEqual({ presentation: 'modal' });
  for (const name of ['qibla', 'manen', 'vader', 'sok-plats', 'moske-rattelse']) {
    expect(optionsFor(name)).toMatchObject({
      presentation: 'modal', headerShown: true, headerTitle: '', headerBackVisible: false,
    });
  }
});

it.each([
  [1, { presentation: 'formSheet', sheetAllowedDetents: 'fitToContents' }],
  [2, { presentation: 'modal' }],
])('fits the one-time alarm sheet to its content unless the text is large (×%s)', async (fontScale, expected) => {
  const window = Dimensions.get('window');
  Dimensions.set({ window: { width: 393, height: 852, scale: 3, fontScale } });
  try {
    await render(<RootLayout />);
    const route = (stackProps().children as ReactElement<ScreenProps>[]).find(child => child.props.name === 'fajr-larm');
    expect(route?.props.options).toMatchObject({ ...expected, headerShown: true });
  } finally {
    await act(() => Dimensions.set({ window }));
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

it.each(['android', 'ios'] as const)('lets the native Settings header own the top inset on %s', async (os) => {
  const descriptor = Object.getOwnPropertyDescriptor(Platform, 'OS')!;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: os });
  try {
    await render(<SettingsLayout />);
    expect(screen.container.queryAll(node => node.props.edges?.includes('top'))).toHaveLength(0);
    const options = stackProps().screenOptions;
    if (typeof options === 'function') throw new Error('Expected static settings options');
    expect(options).toMatchObject({
      headerShown: true, headerShadowVisible: false,
      headerStyle: { backgroundColor: expect.anything() },
      contentStyle: options?.headerStyle,
    });
  } finally {
    Object.defineProperty(Platform, 'OS', descriptor);
  }
});

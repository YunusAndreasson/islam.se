import { afterEach, expect, it, jest } from '@jest/globals';
import { renderHook, waitFor } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { AppState } from 'react-native';

import { SettingsProvider } from '@/lib/settings/context';
import { storage } from '@/lib/storage';
import { LocationProvider, useLocation } from './context';
import { keepGpsFallback, readCachedFix, readStoredFix } from './gps-cache';

const KEY = 'lastGpsCoords:v1';
const damaged = ['{', '{"latitude":999}', 'null', '"Malmö"'];
afterEach(async () => { jest.restoreAllMocks(); await storage.removeItem(KEY); });

it('tells no fix, a damaged one and unreadable storage apart', async () => {
  expect(await readStoredFix()).toBeNull();
  await keepGpsFallback();
  expect(await readStoredFix()).toBeNull();
  for (const value of damaged) {
    await storage.setItem(KEY, value);
    expect(await readStoredFix()).toBeUndefined();
    await storage.setItem(KEY, value);
    expect(await readCachedFix()).toBeNull();
  }
  jest.spyOn(storage, 'getItem').mockRejectedValue(new Error('locked'));
  await expect(readStoredFix()).rejects.toThrow('locked');
  expect(await readCachedFix()).toBeNull();
});

it('forgets a damaged fix once the app is open, and never in the background', async () => {
  const state = Object.getOwnPropertyDescriptor(AppState, 'currentState')!;
  Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'background' });
  try {
    await storage.setItem(KEY, '{');
    expect(await readStoredFix()).toBeUndefined();
    expect(await readStoredFix()).toBeUndefined();
  } finally {
    Object.defineProperty(AppState, 'currentState', state);
  }
  expect(await readStoredFix()).toBeUndefined();
  expect(await readStoredFix()).toBeNull();
});

// It was retried on every foreground and failed each time: with location refused there were
// no reminders and no widget updates again, and nothing on screen said so.
it('a damaged fix does not hold back the schedules when location is refused', async () => {
  await storage.setItem(KEY, '{');
  jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValue({ granted: false, status: 'denied' } as never);
  const { result } = await renderHook(useLocation, {
    wrapper: ({ children }) => <SettingsProvider><LocationProvider>{children}</LocationProvider></SettingsProvider>,
  });
  await waitFor(() => expect(result.current).toMatchObject({ source: 'default', locationReady: true }));
});

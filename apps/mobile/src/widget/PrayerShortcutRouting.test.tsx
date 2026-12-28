import { afterEach, expect, it, jest } from '@jest/globals';
import { act, render } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AppState } from 'react-native';
import { PrayerShortcutRouting } from './PrayerShortcutRouting';

const mockTake = jest.fn<() => Promise<string | null>>();
const mockRemove = jest.fn();
let mockPath = '/';
let mockScreen: () => void;
jest.mock('expo', () => ({
  requireOptionalNativeModule: () => ({
    takePrayerScreen: mockTake,
    addListener: (_event: string, handler: () => void) => {
      mockScreen = handler;
      return { remove: mockRemove };
    },
  }),
}));
jest.mock('expo-router', () => ({
  router: { dismissTo: jest.fn() },
  usePathname: () => mockPath,
}));

const original = AppState.currentState;
afterEach(() => {
  Object.defineProperty(AppState, 'currentState', { configurable: true, value: original });
  jest.restoreAllMocks();
});

it('waits for the cold-launch gate, handles warm controls and ignores unknown destinations', async () => {
  Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' });
  mockTake.mockResolvedValueOnce('qibla').mockResolvedValueOnce('times').mockResolvedValueOnce('other');
  const view = await render(<PrayerShortcutRouting />);
  expect(mockTake).not.toHaveBeenCalled();
  mockPath = '/bonetider';
  await view.rerender(<PrayerShortcutRouting />);
  expect(router.dismissTo).toHaveBeenCalledWith({ pathname: '/bonetider', params: { shortcut: 'qibla' } });
  await act(async () => { mockScreen(); });
  expect(router.dismissTo).toHaveBeenLastCalledWith({ pathname: '/bonetider', params: { shortcut: 'times' } });
  await act(async () => { mockScreen(); });
  expect(router.dismissTo).toHaveBeenCalledTimes(2);
  await view.unmount();
  expect(mockRemove).toHaveBeenCalled();
});

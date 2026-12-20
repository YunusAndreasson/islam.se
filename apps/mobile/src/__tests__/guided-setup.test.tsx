import { beforeEach, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import Bonetider from '@/app/bonetider';
import { loadIntro } from '@/lib/intro';
import { IntroProvider } from '@/lib/intro-context';
import { LocationProvider } from '@/lib/location/context';
import { SettingsProvider } from '@/lib/settings/context';
import { storage } from '@/lib/storage';

jest.setTimeout(30000);

beforeEach(async () => {
  jest.clearAllMocks();
  for (const key of ['prayerSettings:v1', 'introStep:v1', 'introSeen:v1', 'firstReadingDraft:v1']) await storage.removeItem(key);
});

function open() {
  return render(<SettingsProvider><IntroProvider><LocationProvider>
    <Bonetider />
  </LocationProvider></IntroProvider></SettingsProvider>);
}

const tap = (label: string) => fireEvent.press(screen.getByLabelText(label));

it('lets the reader go back, then finishes on the ordinary dock after choosing a city', async () => {
  const app = await open();
  await tap('Välj min stad');
  await tap('Tillbaka');
  expect(screen.getByText('Fajr i Stockholm')).toBeTruthy();
  await tap('Välj min stad');
  await tap('Malmö');
  expect(screen.getByLabelText('Visa alla bönetider')).toBeTruthy();
  expect(screen.queryByLabelText('Stäng tidtabellen')).toBeNull();
  expect((await loadIntro()).history).toBe('completed');
  await app.unmount();
  await open();
  expect(screen.getByLabelText('Visa alla bönetider')).toBeTruthy();
  expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
});

it('opens Stockholm directly without a setup sheet or permission prompt', async () => {
  await open();
  await tap('Visa tider för Stockholm');
  expect(screen.getByLabelText('Visa alla bönetider')).toBeTruthy();
  expect((await loadIntro()).history).toBe('skipped');
  expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
});

it('lets a reader stranded in the old widget step leave without another setup', async () => {
  await storage.setItem('introStep:v1', 'widget');
  await open();
  expect(screen.queryByTestId('widget-preview-photo')).toBeNull();
  await tap('Visa tider för Stockholm');
  expect(screen.getByLabelText('Visa alla bönetider')).toBeTruthy();
});

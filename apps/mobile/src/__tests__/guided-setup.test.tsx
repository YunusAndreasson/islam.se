import { beforeEach, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import Bonetider from '@/app/bonetider';
import { loadIntro, PROGRESS_STEPS } from '@/lib/intro';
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

it('compares two dates, personalizes, resumes after a widget handoff and skips permissions', async () => {
  const app = await open();
  expect(screen.getByText('Fajr i Stockholm')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText(/^15 december, Fajr/));
  expect(screen.getByRole('button', { name: /^15 december, Fajr/, selected: true })).toBeTruthy();
  await tap('Välj min stad');
  await tap('Malmö');
  await tap('Ställ in widget och påminnelser');
  expect(screen.getByTestId('widget-preview-photo')).toBeTruthy();
  expect(await storage.getItem('introStep:v1')).toBe('widget');
  await app.unmount();
  await open();
  expect(screen.getByTestId('widget-preview-photo')).toBeTruthy();
  await tap('Inte nu');
  expect(screen.getByTestId('reminder-preview-photo', { includeHiddenElements: true })).toBeTruthy();
  expect((await loadIntro()).step).toBe(PROGRESS_STEPS.indexOf('reminders'));
  await tap('Tillbaka');
  expect(screen.getByTestId('widget-preview-photo')).toBeTruthy();
  await tap('Inte nu');
  await tap('Inte nu');
  expect((await loadIntro()).status).toBe('done');
  expect(screen.getByLabelText('Tid på kartan')).toBeTruthy();
  expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
});

it('opens today directly from the seasonal story', async () => {
  await open();
  await tap('Visa dagens bönetider');
  expect(screen.getByLabelText('Tid på kartan')).toBeTruthy();
  expect((await loadIntro()).history).toBe('skipped');
  expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
});

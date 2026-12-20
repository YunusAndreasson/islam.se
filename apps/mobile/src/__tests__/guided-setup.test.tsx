import { beforeEach, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import * as alarms from '@/lib/fajr-alarm';
import Bonetider from '@/app/bonetider';
import { loadIntro } from '@/lib/intro';
import { IntroProvider } from '@/lib/intro-context';
import { LocationProvider } from '@/lib/location/context';
import { SettingsProvider } from '@/lib/settings/context';
import { storage } from '@/lib/storage';

jest.setTimeout(30000);

beforeEach(async () => {
  jest.clearAllMocks();
  for (const key of ['prayerSettings:v1', 'introStep:v1', 'introSeen:v1', 'firstReadingDraft:v1', 'remindersDeclined:v1']) await storage.removeItem(key);
});

function open() {
  return render(<SettingsProvider><IntroProvider><LocationProvider>
    <Bonetider />
  </LocationProvider></IntroProvider></SettingsProvider>);
}

const tap = (label: string) => fireEvent.press(screen.getByLabelText(label));

it('lets a city reader try the widget and reminders independently before finishing', async () => {
  const app = await open();
  expect(screen.getByText('Välj din stad')).toBeTruthy();
  await tap('Malmö');
  expect(screen.queryByLabelText('Stäng tidtabellen')).toBeNull();
  await tap('Lägg till widget');
  expect(screen.getByTestId('widget-preview-photo')).toBeTruthy();
  await tap('Stäng');
  await tap('Välj påminnelser');
  expect(screen.getAllByRole('switch')).toHaveLength(5);
  await tap('Tillbaka');
  expect((await loadIntro()).status).toBe('pending');
  await tap('Klart');
  expect(screen.getByLabelText('Visa alla bönetider')).toBeTruthy();
  expect((await loadIntro()).history).toBe('completed');
  await app.unmount();
  await open();
  expect(screen.getByLabelText('Visa alla bönetider')).toBeTruthy();
  expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
});

it('lets the reader skip immediately without a permission prompt', async () => {
  await open();
  await tap('Hoppa över');
  expect(screen.getByLabelText('Visa alla bönetider')).toBeTruthy();
  expect((await loadIntro()).history).toBe('skipped');
  expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
});

it('resumes with local choices after leaving for the home screen', async () => {
  const app = await open();
  await tap('Stockholm');
  await tap('Lägg till widget');
  await app.unmount();
  await open();
  expect(screen.queryByTestId('widget-preview-photo')).toBeNull();
  expect(screen.getByLabelText('Välj påminnelser')).toBeTruthy();
  await tap('Klart');
  expect(screen.getByLabelText('Visa alla bönetider')).toBeTruthy();
});

it('offers the one-time alarm only when supported and does not finish behind the modal', async () => {
  const kit = jest.replaceProperty(alarms, 'alarmKit', { supported: true } as alarms.AlarmBridge);
  try {
    await open();
    await tap('Malmö');
    await tap('Larm för nästa fajr');
    expect(router.push).toHaveBeenCalledWith('/fajr-larm');
    expect((await loadIntro()).status).toBe('pending');
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
  } finally { kit.restore(); }
});

it('keeps the widget and finish action available after declining notifications', async () => {
  const permission = (status: 'undetermined' | 'denied') => ({
    status, granted: false, canAskAgain: status === 'undetermined', expires: 'never',
    ios: { status: status === 'denied' ? 1 : 0 },
  }) as Notifications.NotificationPermissionsStatus;
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue(permission('undetermined'));
  jest.mocked(Notifications.requestPermissionsAsync).mockResolvedValue(permission('denied'));
  await open();
  await tap('Malmö');
  await tap('Välj påminnelser');
  expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
  await tap('Slå på påminnelser');
  expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText('Lägg till widget')).toBeTruthy();
  expect((await loadIntro()).status).toBe('pending');
  await tap('Klart');
  expect(screen.getByLabelText('Visa alla bönetider')).toBeTruthy();
});

it('saves a chosen prayer mask and leaves the remaining setup actions available', async () => {
  const permission = (granted: boolean) => ({
    status: granted ? 'granted' : 'undetermined', granted, canAskAgain: true, expires: 'never',
    ios: { status: granted ? 2 : 0 },
  }) as Notifications.NotificationPermissionsStatus;
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue(permission(false));
  jest.mocked(Notifications.requestPermissionsAsync).mockImplementationOnce(async () => {
    jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue(permission(true));
    return permission(true);
  });
  await open();
  await tap('Malmö');
  await tap('Välj påminnelser');
  await fireEvent.press(screen.getByRole('switch', { name: /^Fajr/ }));
  await tap('Slå på påminnelser');
  expect(await screen.findByLabelText('Ändra påminnelser')).toBeTruthy();
  expect(JSON.parse((await storage.getItem('prayerSettings:v1'))!).notifications).toMatchObject({
    enabled: true, prayers: { fajr: false, dhuhr: true },
  });
  expect(screen.getByLabelText('Lägg till widget')).toBeTruthy();
  expect((await loadIntro()).status).toBe('pending');
  await tap('Klart');
  expect(screen.getByLabelText('Visa alla bönetider')).toBeTruthy();
});

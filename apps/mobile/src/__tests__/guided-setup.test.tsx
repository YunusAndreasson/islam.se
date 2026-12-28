// The first run, end to end on the real map screen: four beats, each passable, nothing asked
// of the OS before the reader's own tap, and a relaunch that opens where they were.
import { beforeEach, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';

import Bonetider from '@/app/bonetider';
import { readBeat } from '@/lib/first-run-flow';
import { loadIntro } from '@/lib/intro';
import { IntroProvider } from '@/lib/intro-context';
import { LocationProvider } from '@/lib/location/context';
import { SettingsProvider } from '@/lib/settings/context';
import { storage } from '@/lib/storage';

jest.setTimeout(30000);

beforeEach(async () => {
  jest.clearAllMocks();
  for (const key of ['prayerSettings:v1', 'introStep:v1', 'introSeen:v1', 'firstRunBeat:v1', 'firstReadingDraft:v1', 'remindersDeclined:v1']) await storage.removeItem(key);
});

function open() {
  return render(<SettingsProvider><IntroProvider><LocationProvider>
    <Bonetider />
  </LocationProvider></IntroProvider></SettingsProvider>);
}

const tap = (label: string | RegExp) => fireEvent.press(screen.getByLabelText(label));
const title = (text: string | RegExp) => screen.getByRole('header', { name: text });
// The dock: the hand-off leaves it closed; either state is the app proper.
const DOCK = /^(Dölj bönetider|Visa alla bönetider)$/;
// In jest there is no painted map, so the line beat speaks in general terms; the town is in
// the reading beside it.
const line = (town: string) => {
  expect(title(/börjar bönen/)).toBeTruthy();
  return screen.getByLabelText(new RegExp(`^Nästa bön.* i ${town}, klockan`));
};

async function choose(town: RegExp) {
  await tap('Sök ort');
  await tap(town);
}

it('walks from the place to the map in four beats without asking the system for anything', async () => {
  const app = await open();
  expect(title('Välj ort')).toBeTruthy();
  expect(screen.getByLabelText('Steg 1 av 4')).toBeTruthy();
  await choose(/^Malmö,/);

  // The line: the reader's own town and their next prayer, with one way on.
  expect(line('Malmö')).toBeTruthy();
  expect(screen.getByLabelText('Steg 2 av 4')).toBeTruthy();
  expect(screen.queryByLabelText('Hoppa över')).toBeNull();
  await tap('Fortsätt');

  expect(title('Påminnelser')).toBeTruthy();
  expect(screen.getByLabelText('Slå på påminnelser')).toBeTruthy();
  await tap('Inte nu');

  expect(title(/Bönetider på hemskärmen/)).toBeTruthy();
  expect(screen.getByLabelText('Steg 4 av 4')).toBeTruthy();
  expect((await loadIntro()).status).toBe('pending');
  await tap('Klar');

  expect(screen.getByLabelText(DOCK)).toBeTruthy();
  expect((await loadIntro()).history).toBe('completed');
  expect(await readBeat()).toBeNull();
  expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();

  await app.unmount();
  await open();
  expect(screen.getByLabelText(DOCK)).toBeTruthy();
  expect(screen.queryByText('Välj ort')).toBeNull();
});

it('lets the reader leave at once, on the labelled default and with nothing scheduled', async () => {
  await open();
  await tap('Hoppa över');
  expect(screen.getByLabelText(DOCK)).toBeTruthy();
  expect((await loadIntro()).history).toBe('skipped');
  expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
  expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
});

it('goes back a beat at a time, and offers the chosen town on the way', async () => {
  await open();
  await choose(/^Göteborg,/);
  await tap('Fortsätt');
  await tap('Tillbaka');
  expect(line('Göteborg')).toBeTruthy();
  await tap('Tillbaka');
  expect(title('Välj ort')).toBeTruthy();
  await tap('Fortsätt med Göteborg');
  expect(line('Göteborg')).toBeTruthy();
});

it('closes the town list with back, without choosing', async () => {
  await open();
  await tap('Sök ort');
  expect(title('Sök ort')).toBeTruthy();
  await tap('Tillbaka');
  expect(title('Välj ort')).toBeTruthy();
  expect(await storage.getItem('prayerSettings:v1')).toBeNull();
});

it('opens where the reader was after the app has been put away', async () => {
  const app = await open();
  await choose(/^Stockholm,/);
  await tap('Fortsätt');
  expect(title('Påminnelser')).toBeTruthy();
  await app.unmount();

  await open();
  expect(await screen.findByRole('header', { name: 'Påminnelser' })).toBeTruthy();
  await tap('Inte nu');
  await tap('Klar');
  expect(screen.getByLabelText(DOCK)).toBeTruthy();
});

it('shows the line to a reader who chose a town and was interrupted before anything else', async () => {
  const app = await open();
  await choose(/^Uppsala,/);
  await storage.removeItem('firstRunBeat:v1');
  await app.unmount();

  await open();
  expect(await screen.findByLabelText(/^Nästa bön.* i Uppsala, klockan/)).toBeTruthy();
});

it('opens the calculation method from the line and keeps the run pending', async () => {
  await open();
  await choose(/^Malmö,/);
  await tap(/^Beräkningsmetod:/);
  expect(router.navigate).toHaveBeenCalledWith('/berakning');
  expect((await loadIntro()).status).toBe('pending');
});

it('asks for notifications only on the reader\'s tap, once, and goes on after a refusal', async () => {
  const permission = (status: 'undetermined' | 'denied') => ({
    status, granted: false, canAskAgain: status === 'undetermined', expires: 'never',
    ios: { status: status === 'denied' ? 1 : 0 },
  }) as Notifications.NotificationPermissionsStatus;
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue(permission('undetermined'));
  jest.mocked(Notifications.requestPermissionsAsync).mockImplementationOnce(async () => {
    jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue(permission('denied'));
    return permission('denied');
  });
  await open();
  await choose(/^Malmö,/);
  await tap('Fortsätt');
  expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
  await tap('Slå på påminnelser');
  expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);

  // No second ask: the beat says where the switch is and lets the reader go on.
  expect(await screen.findByLabelText('Öppna telefonens inställningar')).toBeTruthy();
  expect(screen.queryByLabelText('Slå på påminnelser')).toBeNull();
  expect(screen.queryByLabelText('Inte nu')).toBeNull();
  expect((await loadIntro()).status).toBe('pending');
  await tap('Fortsätt');
  expect(title(/Bönetider på hemskärmen/)).toBeTruthy();
  await tap('Klar');
  expect(screen.getByLabelText(DOCK)).toBeTruthy();
  expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
});

it('turns on the prayers the reader chose and shows the next reminder the system holds', async () => {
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
  await choose(/^Malmö,/);
  await tap('Fortsätt');
  // The five switches are folded away until asked for.
  expect(screen.queryAllByRole('switch')).toHaveLength(0);
  await tap(/^Alla fem bönerna/);
  expect(screen.getAllByRole('switch')).toHaveLength(5);
  await fireEvent.press(screen.getByRole('switch', { name: /^Fajr/ }));
  expect(screen.getByLabelText(/^Fyra av fem böner/)).toBeTruthy();
  await tap('Slå på påminnelser');

  expect(await screen.findByLabelText('Fortsätt')).toBeTruthy();
  expect(screen.queryByLabelText('Slå på påminnelser')).toBeNull();
  expect(JSON.parse((await storage.getItem('prayerSettings:v1'))!).notifications).toMatchObject({
    enabled: true, prayers: { fajr: false, dhuhr: true },
  });
  expect((await loadIntro()).status).toBe('pending');
  await tap('Fortsätt');
  await tap('Klar');
  expect(screen.getByLabelText(DOCK)).toBeTruthy();
  expect((await loadIntro()).history).toBe('completed');
});

// The first run's edges, on the real map screen. guided-setup.test.tsx walks the four beats;
// this file holds what that walk does not reach, and each part is here because it is about
// something that cannot be taken back:
//
//   1. An OS permission dialog is spent once per install. It must fire on a tap and never on
//      a mount, two taps must not put two in flight, and an answer must still stand after
//      the process has died.
//   2. Going back (the control or the Android gesture) stays inside the run, keeps what was
//      chosen and asks the OS nothing.
//   3. A choice that could not be saved is said to be unsaved, where the reader is looking.
//   4. Seeing the introduction again from Inställningar is a re-read: it starts at the start
//      and changes nothing about how the install is remembered to have begun.
//
// (That the map's own soft-ask cards wait for the run, and get their later chance when a
// question is walked past, is pinned in soft-ask-queue.test.tsx.)
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { AccessibilityInfo, AppState, type AppStateStatus, BackHandler, Platform, StyleSheet } from 'react-native';

import Installningar from '@/app/(settings)/installningar';
import Bonetider from '@/app/bonetider';
import { WidgetBeat } from '@/components/intro/beats/WidgetBeat';
import { analytics } from '@/lib/analytics';
import { readBeat } from '@/lib/first-run-flow';
import { hapticSelection, hapticSuccess } from '@/lib/haptics';
import { loadIntro } from '@/lib/intro';
import { IntroProvider, useIntro } from '@/lib/intro-context';
import { LocationProvider } from '@/lib/location/context';
import { resetLocationLaunchCountForTests } from '@/lib/location-hint';
import { resetNotificationLaunchCountForTests } from '@/lib/notification-hint';
import { SettingsProvider } from '@/lib/settings/context';
import { DEFAULT_SETTINGS } from '@/lib/settings/types';
import { storage } from '@/lib/storage';
import { openSystemSettingsLabel } from '@/lib/system-settings';

// The cues are stubbed at the wrapper, so the assertions read "which cue did this moment
// deserve" rather than "which native taptic API did that reach on this platform" — the
// second is lib/haptics' contract and is covered by its own test.
jest.mock('@/lib/haptics', () => ({
  hapticSelection: jest.fn(),
  hapticSuccess: jest.fn(),
  hapticLight: jest.fn(),
  hapticWarning: jest.fn(),
  hapticToggle: jest.fn(),
  hapticGrab: jest.fn(),
  hapticRelease: jest.fn(),
  setHapticsEnabled: jest.fn(),
}));

jest.setTimeout(30_000);

const SETTINGS_KEY = 'prayerSettings:v1';
const INTRO_KEY = 'introSeen:v1';
const NOTIFICATION_HINT_KEY = 'notificationHintSeen:v1';
const SAVE_FAILED = 'Det gick inte att spara. Försök igen.';
// The dock: the hand-off leaves it closed; either state is the app proper.
const DOCK = /^(Dölj bönetider|Visa alla bönetider)$/;

type Answer = 'granted' | 'denied' | 'undetermined';
function permission(status: Answer) {
  return {
    status, granted: status === 'granted', canAskAgain: status !== 'denied', expires: 'never',
    ios: { status: status === 'granted' ? 2 : status === 'denied' ? 1 : 0 },
  } as never;
}

/** What the OS will say to the notification question. The read-only check follows the
 *  answer, as it does on a phone: a fixture that granted the request but kept reporting
 *  'undetermined' would describe an OS that does not exist. */
function answerNotifications(status: 'granted' | 'denied'): void {
  jest.mocked(Notifications.requestPermissionsAsync).mockImplementation(async () => {
    jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue(permission(status));
    return permission(status);
  });
}

/** The same, for location. */
function answerLocation(status: 'granted' | 'denied'): void {
  jest.mocked(Location.requestForegroundPermissionsAsync).mockImplementation(async () => {
    jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValue(permission(status));
    return permission(status);
  });
}

function fixAt(latitude: number, longitude: number): void {
  jest.mocked(Location.getCurrentPositionAsync).mockResolvedValue({
    coords: { latitude, longitude, accuracy: 100 }, timestamp: Date.now(),
  } as Location.LocationObject);
}

const tree = (page: ReactNode) => (
  <SettingsProvider><IntroProvider><LocationProvider>{page}</LocationProvider></IntroProvider></SettingsProvider>
);
const open = () => render(tree(<Bonetider />));
const tap = (label: string | RegExp) => fireEvent.press(screen.getByLabelText(label));
const title = (text: string | RegExp) => screen.getByRole('header', { name: text });
const line = (town: string) => screen.getByLabelText(new RegExp(`^Nästa bön.* i ${town}, klockan`));
const settings = async () => JSON.parse((await AsyncStorage.getItem(SETTINGS_KEY)) ?? '{}');

async function choose(town: RegExp) {
  await tap('Sök ort');
  await tap(town);
}

/** Two presses before React has committed the first. */
async function tapTwice(label: string) {
  const control = screen.getByLabelText(label);
  await act(async () => {
    await fireEvent.press(control);
    await fireEvent.press(control);
  });
}

// Android's back, as the system delivers it: to the listeners still registered, newest first.
const backListeners = new Set<Parameters<typeof BackHandler.addEventListener>[1]>();
let listen: ReturnType<typeof jest.spyOn>;
let hear: ReturnType<typeof jest.spyOn>;
async function pressAndroidBack(): Promise<boolean> {
  let handled = false;
  await act(async () => {
    for (const listener of [...backListeners].reverse()) {
      if (listener({ type: 'hardwareBackPress', timeStamp: Date.now() })) { handled = true; break; }
    }
  });
  return handled;
}

/** The app comes back to the foreground: every listener still subscribed hears it. */
const appStateListeners = new Set<(state: AppStateStatus) => void>();
async function returnToApp() {
  await act(async () => {
    for (const listener of [...appStateListeners]) listener('active');
  });
}

// The app is in the foreground: the first run counts its beats, and takes the Android back
// gesture, only while the map screen is the one in front.
const APP_STATE = Object.getOwnPropertyDescriptor(AppState, 'currentState');

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' });
  resetLocationLaunchCountForTests();
  resetNotificationLaunchCountForTests();
  jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValue(permission('undetermined'));
  jest.mocked(Location.getLastKnownPositionAsync).mockResolvedValue(null);
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue(permission('undetermined'));
  answerLocation('granted');
  answerNotifications('granted');
  fixAt(59.3293, 18.0686);
  backListeners.clear();
  appStateListeners.clear();
  hear = jest.spyOn(AppState, 'addEventListener').mockImplementation((event, listener) => {
    const heard = listener as (state: AppStateStatus) => void;
    if (event === 'change') appStateListeners.add(heard);
    return { remove: () => { appStateListeners.delete(heard); } };
  });
  const add = BackHandler.addEventListener.bind(BackHandler);
  listen = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((event, listener) => {
    const subscription = add(event, listener);
    backListeners.add(listener);
    return { remove: () => { backListeners.delete(listener); subscription.remove(); } };
  });
});

afterEach(() => {
  listen.mockRestore();
  hear.mockRestore();
  if (APP_STATE) Object.defineProperty(AppState, 'currentState', APP_STATE);
});

describe('the first run', () => {
  describe('taps that arrive twice', () => {
    it('moves one beat for two taps on the way forward', async () => {
      await open();
      await choose(/^Malmö,/);
      await tapTwice('Fortsätt');
      expect(title('Påminnelser')).toBeTruthy();
      expect(screen.queryByRole('header', { name: /Bönetider på hemskärmen/ })).toBeNull();
    });

    it('finishes once for two taps on the last beat', async () => {
      await open();
      await choose(/^Malmö,/);
      await tap('Fortsätt');
      await tap('Inte nu');
      expect(hapticSuccess).not.toHaveBeenCalled();
      await tapTwice('Klar');
      // Confirm, once: the run is done and the map is what comes next.
      expect(hapticSuccess).toHaveBeenCalledTimes(1);
      expect(screen.getByLabelText(DOCK)).toBeTruthy();
      expect((await loadIntro()).history).toBe('completed');
    });

    it('puts one location dialog on screen, however fast the button is tapped twice', async () => {
      fixAt(57.7089, 11.9746);
      await open();
      // Both presses land before any state has committed — the case a `busy` state cannot
      // catch and an in-flight guard can.
      await tapTwice('Använd min plats');
      expect(await screen.findByLabelText(/^Nästa bön.* i Göteborg, klockan/)).toBeTruthy();
      expect(Location.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);
      expect((await settings()).locationMode).toBe('gps');
    });
  });

  // Leaving at once is a dismissal, and the policy in lib/haptics gives dismissals no cue.
  it('stays silent when the run is left at once, and remembers that it was', async () => {
    await open();
    await tap('Hoppa över');
    expect(hapticSelection).not.toHaveBeenCalled();
    expect(hapticSuccess).not.toHaveBeenCalled();
    // Skipping is a real answer to "shall I explain the app?": not asked again next launch.
    expect(await AsyncStorage.getItem(INTRO_KEY)).not.toBeNull();
    expect((await loadIntro()).status).toBe('done');
  });

  // Android cut the g of »Sverige« off at the last line's box.
  it('leaves room for the letters that reach below the line in its serif titles', async () => {
    await open();
    for (const text of ['Bönetider\ni Sverige', 'Välj ort']) {
      expect(StyleSheet.flatten(title(text).props.style).overflow).toBe('visible');
    }
  });

  // iOS has no live regions, so what the last beat already knows has to be said.
  it('says on iOS that the widget is already in place', async () => {
    const real = Platform.OS;
    Platform.OS = 'ios';
    const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockImplementation(() => undefined);
    try {
      await render(<WidgetBeat now={Date.now()} placed occasion="later" onDone={jest.fn()} />, {
        wrapper: ({ children }) => tree(children),
      });
      await waitFor(() => expect(say.mock.calls.map(([text]) => text)).toContain('Widgeten finns redan på hemskärmen.'));
    } finally {
      say.mockRestore();
      Platform.OS = real;
    }
  });

  describe('going back', () => {
    it('hands the Android gesture back to the system on the first beat', async () => {
      await open();
      expect(title('Välj ort')).toBeTruthy();
      // There is no beat before this one, and swallowing the gesture here would make the OS
      // back do nothing at all — which reads as a frozen app rather than as a boundary.
      expect(await pressAndroidBack()).toBe(false);
      expect(title('Välj ort')).toBeTruthy();
      expect(screen.queryByLabelText('Tillbaka')).toBeNull();
    });

    it('steps back on the Android gesture, keeps the town and asks the OS nothing', async () => {
      await open();
      await choose(/^Göteborg,/);
      await tap('Fortsätt');
      expect(title('Påminnelser')).toBeTruthy();

      expect(await pressAndroidBack()).toBe(true);
      expect(line('Göteborg')).toBeTruthy();
      // Felt as well as seen: the progress mark moved.
      expect(hapticSelection).toHaveBeenCalled();
      expect(await pressAndroidBack()).toBe(true);
      expect(title('Välj ort')).toBeTruthy();
      expect(screen.getByLabelText('Fortsätt med Göteborg')).toBeTruthy();
      // Coming back is a view of what is already chosen, not a second dialog to dismiss.
      expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
      expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
      expect((await settings()).manualLocation.name).toBe('Göteborg');

      // And forward again from where they are, with the same town.
      await tap('Fortsätt med Göteborg');
      expect(line('Göteborg')).toBeTruthy();
    });

    it('closes the town list on the Android gesture before it leaves the beat', async () => {
      await open();
      await choose(/^Göteborg,/);
      await tap('Tillbaka');
      await tap('Byt ort');
      expect(title('Sök ort')).toBeTruthy();
      expect(await pressAndroidBack()).toBe(true);
      expect(title('Välj ort')).toBeTruthy();
      expect(screen.getByLabelText('Fortsätt med Göteborg')).toBeTruthy();
    });
  });

  describe('the place', () => {
    it('writes the chosen town, and the manual mode that goes with it', async () => {
      await open();
      await choose(/^Göteborg,/);
      const stored = await settings();
      expect(stored.locationMode).toBe('manual');
      expect(stored.manualLocation.name).toBe('Göteborg');
      expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    });

    // Nothing may be written before the run's own marker is on disk (lib/intro): a settings
    // blob without it reads as an install that predates the introduction.
    it('takes no town it could not save the run\'s marker for, and takes it on the next tap', async () => {
      await open();
      await tap('Sök ort');
      const write = jest.spyOn(storage, 'setItem').mockRejectedValueOnce(new Error('disk unavailable'));
      try {
        await tap(/^Malmö,/);
        expect(await AsyncStorage.getItem(SETTINGS_KEY)).toBeNull();
        expect(title('Sök ort')).toBeTruthy();
      } finally { write.mockRestore(); }
      await tap(/^Malmö,/);
      expect(line('Malmö')).toBeTruthy();
      expect(await settings()).toMatchObject({ locationMode: 'manual', manualLocation: { name: 'Malmö' } });
    });

    it('says so in the town list when the choice cannot be saved', async () => {
      await open();
      await tap('Sök ort');
      const write = jest.spyOn(storage, 'setItem').mockRejectedValueOnce(new Error('disk unavailable'));
      try {
        await tap(/^Malmö,/);
        // The reader is looking at the list, and a tap that did nothing needs a reason there.
        expect(title('Sök ort')).toBeTruthy();
        expect(screen.getByText(SAVE_FAILED)).toBeTruthy();
      } finally { write.mockRestore(); }
    });

    it('offers the phone\'s settings after a refusal, and a town is still one tap away', async () => {
      answerLocation('denied');
      await open();
      await tap('Använd min plats');

      expect(await screen.findByText('Appen har inte tillgång till din plats.')).toBeTruthy();
      // The OS will not ask again, so the button that asks is gone rather than left dead.
      expect(screen.queryByLabelText('Använd min plats')).toBeNull();
      expect(screen.getByLabelText(openSystemSettingsLabel())).toBeTruthy();
      expect(Location.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);

      await choose(/^Malmö,/);
      expect(line('Malmö')).toBeTruthy();
      expect(Location.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);
    });

    it('lets the reader try again after a fix that failed, and the retry really fires', async () => {
      // The OS said YES; the fix itself failed — services off, or no satellite before the
      // timeout. Nothing was refused, so the very next tap can succeed, and the button that
      // asks must still be there for it.
      jest.mocked(Location.getCurrentPositionAsync).mockRejectedValueOnce(new Error('location services off'));
      await open();
      await tap('Använd min plats');
      expect(await screen.findByText('Det gick inte att hämta din plats.')).toBeTruthy();

      await tap('Använd min plats');
      expect(await screen.findByLabelText(/^Nästa bön.* i Stockholm, klockan/)).toBeTruthy();
      expect(Location.getCurrentPositionAsync).toHaveBeenCalledTimes(2);
    });

    // A fix far from every Swedish town used to silently become the place for the first alarm.
    // It used to follow the reader into the list, over a search that had not failed.
    it('leaves the failed fix behind when the reader opens the town list', async () => {
      jest.mocked(Location.getCurrentPositionAsync).mockRejectedValueOnce(new Error('location services off'));
      await open();
      await tap('Använd min plats');
      expect(await screen.findByText('Det gick inte att hämta din plats.')).toBeTruthy();

      await tap('Sök ort');
      expect(title('Sök ort')).toBeTruthy();
      expect(screen.queryByText('Det gick inte att hämta din plats.')).toBeNull();
    });

    it('asks before using a position outside Sweden, and a town chosen instead is the place', async () => {
      fixAt(52.52, 13.405);
      await open();
      await tap('Använd min plats');
      expect(await screen.findByRole('header', { name: 'Använda den här platsen?' })).toBeTruthy();
      expect(screen.getByText('Din plats ligger utanför Sverige. 52,52° N, 13,40° O')).toBeTruthy();
      expect((await settings()).locationMode).not.toBe('gps');

      await tap('Sök ort');
      await tap(/^Malmö,/);
      expect(line('Malmö')).toBeTruthy();
      expect(await settings()).toMatchObject({ locationMode: 'manual', manualLocation: { name: 'Malmö' } });
    });

    it('uses a position outside Sweden once the reader says so', async () => {
      fixAt(52.52, 13.405);
      await open();
      await tap('Använd min plats');
      await fireEvent.press(await screen.findByLabelText('Använd platsen'));
      expect(await screen.findByLabelText(/^Nästa bön/)).toBeTruthy();
      expect(screen.getByLabelText('Steg 2 av 4')).toBeTruthy();
      expect((await settings()).locationMode).toBe('gps');
    });

    describe('a reader who chose GPS, back after the app was closed on the reminders beat', () => {
      async function leaveOnReminders() {
        const app = await open();
        await tap('Använd min plats');
        expect(await screen.findByLabelText('Steg 2 av 4')).toBeTruthy();
        await tap('Fortsätt');
        expect(title('Påminnelser')).toBeTruthy();
        await app.unmount();
      }

      it('goes on from that beat once the position is confirmed again', async () => {
        await leaveOnReminders();
        await open();
        expect(await screen.findByRole('header', { name: 'Påminnelser' }, { timeout: 4000 })).toBeTruthy();
        expect(screen.getByLabelText('Steg 3 av 4')).toBeTruthy();
      });

      // Location allowed once: at the next launch the permission is gone and no fix will ever
      // be confirmed. The run used to wait for one for ever, with nothing on the map but its
      // title. Now the reader is asked for a place after a short wait.
      it('is asked for a place again when no position can be had', async () => {
        await leaveOnReminders();
        jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValue(permission('undetermined'));
        await open();
        expect(await screen.findByRole('header', { name: 'Välj ort' }, { timeout: 5000 })).toBeTruthy();
        expect(screen.getByLabelText('Använd min plats')).toBeTruthy();
      });

      // The question about a new position can come up over any beat, and its »Sök ort« used
      // to open a town list that only the place beat could show: an empty, full-height sheet.
      it('can look for a town instead of taking the position it has moved to', async () => {
        await leaveOnReminders();
        fixAt(57.7089, 11.9746);
        await open();
        expect(await screen.findByRole('header', { name: 'Använda den här platsen?' }, { timeout: 5000 })).toBeTruthy();
        await tap('Sök ort');
        await tap(/^Malmö,/);
        expect(line('Malmö')).toBeTruthy();
        expect(await settings()).toMatchObject({ locationMode: 'manual', manualLocation: { name: 'Malmö' } });
      });
    });
  });

  describe('reminders', () => {
    async function toReminders() {
      const app = await open();
      await choose(/^Malmö,/);
      await tap('Fortsätt');
      expect(title('Påminnelser')).toBeTruthy();
      return app;
    }

    it('closes the map card\'s question once the OS has answered', async () => {
      await toReminders();
      await tap('Slå på påminnelser');
      expect(await screen.findByLabelText('Fortsätt')).toBeTruthy();
      expect((await settings()).notifications.enabled).toBe(true);
      const record = JSON.parse((await AsyncStorage.getItem(NOTIFICATION_HINT_KEY)) as string);
      expect(record.resolved).toBe(true);
    });

    it('offers the same action again after an answer that could not be read', async () => {
      await toReminders();
      jest.mocked(Notifications.requestPermissionsAsync).mockRejectedValueOnce(new Error('bridge interrupted'));
      await tap('Slå på påminnelser');
      expect(await screen.findByText('Det gick inte att kontrollera notiserna. Försök igen.')).toBeTruthy();
      expect(screen.getByLabelText('Slå på påminnelser')).toBeTruthy();
      expect((await settings()).notifications?.enabled ?? false).toBe(false);
    });

    // Continuing must keep the choice on screen when it cannot be saved before the OS prompt:
    // the prompt may take the app away, and the choice has to be there when it comes back.
    it('keeps the choice on screen when it cannot be saved before the system\'s question', async () => {
      await toReminders();
      const write = jest.spyOn(storage, 'setItem').mockRejectedValueOnce(new Error('disk busy'));
      try {
        await tap('Slå på påminnelser');
        expect(await screen.findByText('Det gick inte att spara ditt val. Försök igen.')).toBeTruthy();
        expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
      } finally { write.mockRestore(); }
      await tap('Slå på påminnelser');
      expect(await screen.findByLabelText('Fortsätt')).toBeTruthy();
      expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    });

    // A settings blob written mid-run used to look like an install that predates the
    // introduction on restart, sending the reader straight to the map.
    it('reopens on this beat with the refusal still standing after process death', async () => {
      answerNotifications('denied');
      const app = await toReminders();
      await tap('Slå på påminnelser');
      expect(await screen.findByText(/Notiser är avstängda för islam\.se/)).toBeTruthy();
      expect(await AsyncStorage.getItem('remindersDeclined:v1')).toBeTruthy();
      expect((await settings()).notifications?.enabled ?? false).toBe(false);
      await app.unmount();

      expect((await loadIntro()).status).toBe('pending');
      await open();
      expect(await screen.findByRole('header', { name: 'Påminnelser' })).toBeTruthy();
      expect(await screen.findByText(/Notiser är avstängda för islam\.se/)).toBeTruthy();
      expect(screen.getByLabelText('Öppna telefonens inställningar')).toBeTruthy();
      expect(screen.queryByLabelText('Slå på påminnelser')).toBeNull();
      // The one dialog was spent before the process died. Nothing asks again.
      expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
      await tap('Fortsätt');
      expect(title(/Bönetider på hemskärmen/)).toBeTruthy();
    });

    // A trip to the phone's settings can change the permission, but it cannot commit the
    // reminder preference: nothing is switched on behind the reader's back on the way home.
    it('offers the reminders again, and switches nothing on, once Settings allow them after a refusal', async () => {
      answerNotifications('denied');
      await toReminders();
      await tap('Slå på påminnelser');
      expect(await screen.findByText(/Notiser är avstängda för islam\.se/)).toBeTruthy();

      jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue(permission('granted'));
      await returnToApp();

      expect((await settings()).notifications?.enabled ?? false).toBe(false);
      expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
      // The refusal used to stand here for good, over a permission already given.
      expect(screen.queryByText(/Notiser är avstängda/)).toBeNull();
      await tap('Slå på påminnelser');
      await waitFor(async () => expect((await settings()).notifications?.enabled).toBe(true));
      // The one dialog stays spent, and the run goes on.
      expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
      await tap('Fortsätt');
      expect(title(/Bönetider på hemskärmen/)).toBeTruthy();
    });

    it('closes the open list of prayers on the Android gesture before it leaves the beat', async () => {
      await toReminders();
      await tap('Alla fem bönerna. Ändra');
      expect(screen.getAllByRole('switch')).toHaveLength(5);

      expect(await pressAndroidBack()).toBe(true);
      expect(screen.queryAllByRole('switch')).toHaveLength(0);
      expect(title('Påminnelser')).toBeTruthy();

      expect(await pressAndroidBack()).toBe(true);
      expect(screen.queryByRole('header', { name: 'Påminnelser' })).toBeNull();
    });
  });

  describe('seen again from Inställningar', () => {
    const MALMO = { name: 'Malmö', latitude: 55.60587, longitude: 13.00073 };

    /** A reader long past the introduction opens Inställningar and asks for it again. */
    async function replay(notifications?: object) {
      await AsyncStorage.setItem(INTRO_KEY, JSON.stringify({ completed: true, outcome: 'completed' }));
      await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({ locationMode: 'manual', manualLocation: MALMO, notifications }));
      Object.assign(router, { canDismiss: jest.fn(() => false), dismissAll: jest.fn() });
      const app = await render(tree(<Installningar />));
      await fireEvent.press(await screen.findByText('Visa introduktionen igen'));
      expect(router.dismissTo).toHaveBeenCalledWith('/bonetider');
      // The sheet is dismissed and the map is in front again, under the same providers.
      await app.rerender(tree(<Bonetider />));
    }

    it('starts at the first beat with the reader\'s own town, and walks to the map', async () => {
      const track = jest.spyOn(analytics, 'track').mockResolvedValue(undefined);
      await replay();
      expect(title('Välj ort')).toBeTruthy();
      expect(screen.getByLabelText('Steg 1 av 4')).toBeTruthy();
      await tap('Fortsätt med Malmö');
      expect(line('Malmö')).toBeTruthy();
      await tap('Fortsätt');
      await tap('Inte nu');
      await tap('Klar');

      expect(screen.getByLabelText(DOCK)).toBeTruthy();
      // A re-read leaves no bookmark: the next launch is an ordinary one.
      expect(await readBeat()).toBeNull();
      expect(await loadIntro()).toMatchObject({ status: 'done', history: 'completed' });
      expect(await settings()).toMatchObject({ locationMode: 'manual', manualLocation: { name: 'Malmö' } });
      const views = track.mock.calls.filter(([event]) => event === 'Onboarding Step Viewed');
      expect(views.length).toBeGreaterThan(0);
      for (const [, properties] of views) expect(properties).toMatchObject({ replay: true });
      expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
      expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
      track.mockRestore();
    });

    // The beat used to write the defaults back over everything the reader had set for their
    // reminders: leads, sounds, the prayers switched off and the two optional alerts.
    it('switches reminders on again without touching how the reader has set them', async () => {
      const d = DEFAULT_SETTINGS.notifications;
      const own = { ...d, enabled: false, prayers: { ...d.prayers, dhuhr: false }, lead: { ...d.lead, maghrib: 15 },
        sound: { ...d.sound, fajr: 'silent' }, fajrWindowEnd: true, lastThird: true };
      await replay(own);
      await tap('Fortsätt med Malmö');
      await tap('Fortsätt');
      expect(screen.getByLabelText(/^Fyra av fem böner/)).toBeTruthy();
      await tap('Slå på påminnelser');
      expect(await screen.findByLabelText('Fortsätt')).toBeTruthy();
      await waitFor(async () => expect((await settings()).notifications).toEqual({ ...own, enabled: true }));
    });

    // The introduction takes the open dock's place without closing it. The map went on
    // believing in an open dock, and Android's back did nothing for the rest of the visit.
    it('leaves Android back to the system when it was asked for over an open dock', async () => {
      await AsyncStorage.setItem(INTRO_KEY, JSON.stringify({ completed: true, outcome: 'completed' }));
      await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({ locationMode: 'manual', manualLocation: MALMO }));
      let again = () => {};
      function Replay() { again = useIntro().replay; return null; }
      await render(tree(<><Replay /><Bonetider /></>));
      await act(async () => { await fireEvent(screen.getByTestId('prayer-dock-toggle'), 'accessibilityTap'); });
      expect(screen.getByLabelText('Dölj bönetider')).toBeTruthy();
      await act(async () => again());
      await tap('Hoppa över');
      expect(screen.getByLabelText('Visa alla bönetider')).toBeTruthy();
      expect(await pressAndroidBack()).toBe(false);
    });

    // intro_status says how the install BEGAN. A reader who finished the introduction and
    // later re-reads it, leaving through "Hoppa över", has not become someone who skipped it.
    it('can be left at once without becoming an install that skipped the introduction', async () => {
      await replay();
      await tap('Hoppa över');
      expect(screen.getByLabelText(DOCK)).toBeTruthy();
      expect(JSON.parse((await AsyncStorage.getItem(INTRO_KEY)) as string)).toMatchObject({ outcome: 'completed' });
      expect(await settings()).toMatchObject({ locationMode: 'manual', manualLocation: { name: 'Malmö' } });
    });
  });

  // The onboarding funnel. Each beat is named, not titled (titles are copy and change), and
  // the end event says what the run produced: where the reader stopped, how the location
  // ended up set, and whether reminders can reach them.
  describe('what it reports', () => {
    let track: ReturnType<typeof jest.spyOn>;
    const tracked = (): [string, unknown][] =>
      jest.mocked(analytics.track).mock.calls.map(([event, properties]) => [event, properties]);
    const named = (name: string) => tracked().filter(([event]) => event === name);
    beforeEach(() => {
      track = jest.spyOn(analytics, 'track').mockResolvedValue(undefined);
    });
    afterEach(() => track.mockRestore());

    it('one view per beat shown, and how it ended when walked to the end', async () => {
      await open();
      await waitFor(() => expect(named('Onboarding Step Viewed')).toHaveLength(1));
      await choose(/^Malmö,/);
      await waitFor(() => expect(named('Onboarding Step Viewed')).toHaveLength(2));
      await tap('Fortsätt');
      await waitFor(() => expect(named('Onboarding Step Viewed')).toHaveLength(3));
      await tap('Inte nu');
      await waitFor(() => expect(named('Onboarding Step Viewed')).toHaveLength(4));
      await tap('Klar');

      expect(named('Onboarding Step Viewed')).toEqual([
        ['Onboarding Step Viewed', { step: 'place', index: 0, replay: false }],
        ['Onboarding Step Viewed', { step: 'line', index: 1, replay: false }],
        ['Onboarding Step Viewed', { step: 'reminders', index: 2, replay: false }],
        ['Onboarding Step Viewed', { step: 'widget', index: 3, replay: false }],
      ]);
      expect(named('Intro Completed')).toEqual([
        ['Intro Completed', { at_step: 'widget', replay: false, location_source: 'manual', reminders: 'off' }],
      ]);
      expect(named('Intro Skipped')).toEqual([]);
      // The answer was reported by its surface, never the place itself.
      expect(tracked()).toContainEqual(['Location Set', { source: 'manual', context: 'intro' }]);
      for (const [, properties] of tracked()) {
        expect(JSON.stringify(properties ?? {})).not.toMatch(/Malmö|55\.6|13\.0/);
      }
    });

    it('reports leaving at once as a skip with nothing set up', async () => {
      await open();
      await tap('Hoppa över');
      expect(screen.getByLabelText(DOCK)).toBeTruthy();
      expect(named('Intro Skipped')).toEqual([
        ['Intro Skipped', { at_step: 'place', replay: false, location_source: 'default', reminders: 'off' }],
      ]);
      expect(named('Intro Completed')).toEqual([]);
    });
  });
});

// The map's two soft asks, as ONE ordered queue.
//
// The app stands in front of two OS permission dialogs — location and notifications — and
// each is spent exactly once per install. Both are therefore offered by a card that
// explains first, and both cards land on the same piece of screen, one beat after the map
// settles. That makes their interaction, not either card on its own, the thing most likely
// to go wrong: two unprompted cards stacking, or the second one's single retry being
// silently burned on launches where it was never rendered.
//
// The contract, asserted below:
//   1. At most ONE card per launch.
//   2. Location goes first — a reminder for the wrong city's Fajr is a reminder at the
//      wrong time, so the position question is a prerequisite for the reminder question.
//   3. A deferred card is DEFERRED, not consumed: its own record is untouched.
//   4. A user who already named their city is never asked for GPS on top of it.
//   5. Nothing fires under the first run, which asks the same two questions itself, nor in
//      the session that finishes it. A question the reader walked past there is asked by
//      its card on a later launch.
//
// (The cards themselves are covered in components/map/{Location,Notification}Hint.test.tsx;
// the frequency policy in lib/__tests__/{hints,notification-hint}.test.ts. This file only
// exercises the sequencing that bonetider.tsx owns.)
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import type { ReactNode } from 'react';
import { AppState } from 'react-native';

import Bonetider from '@/app/bonetider';
import { analytics } from '@/lib/analytics';
import { IntroProvider } from '@/lib/intro-context';
import { LocationProvider } from '@/lib/location/context';
import { resetLocationLaunchCountForTests } from '@/lib/location-hint';
import { resetNotificationLaunchCountForTests } from '@/lib/notification-hint';
import { SettingsProvider } from '@/lib/settings/context';

const SETTINGS_KEY = 'prayerSettings:v1';
const LOCATION_HINT_KEY = 'locationHintSeen:v1';
const NOTIFICATION_HINT_KEY = 'notificationHintSeen:v1';

// Mirrors the beat timings in bonetider.tsx. Duplicated rather than exported because the
// test asserts the SEQUENCE, not the numbers — if a beat is retuned, this still passes.
const HINT_DELAY_MS = 1000;

const APP_STATE = Object.getOwnPropertyDescriptor(AppState, 'currentState');

const MAP_RENDER_TIMEOUT = 20_000;

/** `introSeen` decides whether the map may arm its queue at all. The default is the
 *  settled world these tests are about: the introduction is behind the user. Passing
 *  false mounts the provider, and storage then decides: a fresh install gets the first run
 *  over the map. */
function withProviders(node: ReactNode, introSeen = true) {
  return (
    <SettingsProvider>
      {introSeen ? (
        // No IntroProvider: useOptionalIntroStatus falls back to 'done', which is exactly
        // how every other screen test mounts this screen.
        <LocationProvider>{node}</LocationProvider>
      ) : (
        <IntroProvider>
          <LocationProvider>{node}</LocationProvider>
        </IntroProvider>
      )}
    </SettingsProvider>
  );
}

function permission(status: 'granted' | 'denied' | 'undetermined') {
  return {
    status,
    granted: status === 'granted',
    canAskAgain: status !== 'denied',
    expires: 'never',
  };
}

function setPermissions(location: 'granted' | 'denied' | 'undetermined', notifications: 'granted' | 'denied' | 'undetermined') {
  jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValue(permission(location) as never);
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue(permission(notifications) as never);
}

/** Renders the map and brings it to the state where the offer gate is armed: the camera
 *  has settled (every overlay is gated on the first settled region event). */
async function launchMap(introSeen = true): Promise<void> {
  await render(withProviders(<Bonetider />, introSeen));
  await act(async () => {});

  await act(async () => {
    await fireEvent(screen.getByTestId('sweden-map'), 'regionDidChange', {
      nativeEvent: { zoom: 4.5, bounds: [11.15, 55.35, 23.7, 69.0] },
    });
  });

}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
  // The gate's work is a chain of awaits (permission read → hint record → decision), so
  // the timer firing is only the start of it.
  await act(async () => {});
}

/** Runs the whole launch sequence: one beat after the map settles, the gate decides and
 *  a card arrives (or none does). */
async function runOfferSequence(): Promise<void> {
  await advance(HINT_DELAY_MS);
}

const locationCard = () => screen.queryByText('Visa tider för din plats');
const notificationCard = () => screen.queryByText('Påminn om bönetider');

describe('the map offers at most one soft ask per launch', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.clearAllMocks();
    resetNotificationLaunchCountForTests();
    resetLocationLaunchCountForTests();
    Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' });
    jest.useFakeTimers();
  });

  afterEach(() => {
    if (APP_STATE) Object.defineProperty(AppState, 'currentState', APP_STATE);
    jest.useRealTimers();
  });

  it('does not spend a showing while the app is in the background', async () => {
    Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'background' });
    setPermissions('undetermined', 'undetermined');
    await launchMap();
    await runOfferSequence();

    expect(locationCard()).toBeNull();
    expect(notificationCard()).toBeNull();
    expect(await AsyncStorage.getItem(LOCATION_HINT_KEY)).toBeNull();
    expect(await AsyncStorage.getItem(NOTIFICATION_HINT_KEY)).toBeNull();
  }, MAP_RENDER_TIMEOUT);

  it(
    'asks for location first and leaves the notification hint completely untouched',
    async () => {
      setPermissions('undetermined', 'undetermined');

      await launchMap();
      await runOfferSequence();

      expect(locationCard()).toBeTruthy();
      // Contract 1: the two cards never share the screen.
      expect(notificationCard()).toBeNull();
      // Contract 3, and the reason lib/hints gives each store its own launch guard: the
      // notification hint is DEFERRED, not consumed. If this record existed, launches
      // spent showing the location card would tick the notification card's retry clock
      // forward, and a user who dismissed location twice could reach the two-showing cap
      // on a card they had never seen — never learning prayer reminders exist at all.
      expect(await AsyncStorage.getItem(NOTIFICATION_HINT_KEY)).toBeNull();

      const stored = JSON.parse((await AsyncStorage.getItem(LOCATION_HINT_KEY)) as string);
      expect(stored).toEqual({ launches: 1, shown: 1, resolved: false });
    },
    MAP_RENDER_TIMEOUT,
  );

  it(
    'does not follow one card with the other in the same launch',
    async () => {
      setPermissions('undetermined', 'undetermined');

      await launchMap();
      await runOfferSequence();
      await fireEvent.press(screen.getByLabelText('Stäng'));

      // Give the sequence every chance to restart: the gate's conditions are all still
      // true after a dismissal, and only introOfferDone stops it.
      await advance(HINT_DELAY_MS);

      expect(locationCard()).toBeNull();
      expect(notificationCard()).toBeNull();
    },
    MAP_RENDER_TIMEOUT,
  );

  it(
    'moves on to reminders once the location question is settled',
    async () => {
      setPermissions('granted', 'undetermined');

      await launchMap();
      await runOfferSequence();

      expect(notificationCard()).toBeTruthy();
      expect(locationCard()).toBeNull();
      // The queue drained rather than skipped: nothing was recorded against location.
      expect(await AsyncStorage.getItem(LOCATION_HINT_KEY)).toBeNull();
    },
    MAP_RENDER_TIMEOUT,
  );

  // Permission Card Shown / Closed: how often each card is seen, which of its two showings
  // it was, and whether the reader sent it away before answering.
  it(
    'reports the card it shows, which showing it is, and a dismissal by its state',
    async () => {
      const track = jest.spyOn(analytics, 'track').mockResolvedValue(undefined);
      setPermissions('undetermined', 'undetermined');

      await launchMap();
      await runOfferSequence();
      await fireEvent.press(screen.getByLabelText('Stäng'));

      const cardEvents = track.mock.calls.filter(([event]) => String(event).startsWith('Permission Card'));
      expect(cardEvents).toEqual([
        ['Permission Card Shown', { permission: 'location', showing: 1 }],
        ['Permission Card Closed', { permission: 'location', state: 'ask' }],
      ]);
      track.mockRestore();
    },
    MAP_RENDER_TIMEOUT,
  );

  // Contract 4. Someone who has picked a city by hand has answered the location question
  // in the way the app offered them; asking for GPS on top of that second-guesses them.
  it(
    'never asks for GPS from a user who already named their city',
    async () => {
      await AsyncStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({
          locationMode: 'manual',
          manualLocation: { name: 'Göteborg', latitude: 57.7089, longitude: 11.9746 },
        }),
      );
      setPermissions('undetermined', 'undetermined');

      await launchMap();
      await runOfferSequence();

      expect(locationCard()).toBeNull();
      expect(notificationCard()).toBeTruthy();
    },
    MAP_RENDER_TIMEOUT,
  );

  // If there is nothing to ask, a daily user's cold launch shows nothing at all.
  it(
    'stays quiet — and shows no card at all — when both permissions are answered',
    async () => {
      setPermissions('granted', 'granted');

      await launchMap();
      await runOfferSequence();

      expect(locationCard()).toBeNull();
      expect(notificationCard()).toBeNull();
      expect(await AsyncStorage.getItem(LOCATION_HINT_KEY)).toBeNull();
      expect(await AsyncStorage.getItem(NOTIFICATION_HINT_KEY)).toBeNull();
    },
    MAP_RENDER_TIMEOUT,
  );

  // Contract 5. The first run asks these same two questions with a beat of context in front
  // of each, on this very screen. If the queue armed anyway it would spend a showing on a
  // card under the sheet — and could put the OS dialog on screen BEHIND it, which is the
  // exact failure the soft asks exist to prevent.
  it(
    'never fires under the first run',
    async () => {
      setPermissions('undetermined', 'undetermined');

      await launchMap(false);
      await runOfferSequence();

      expect(screen.getByRole('header', { name: 'Välj ort' })).toBeTruthy();
      expect(locationCard()).toBeNull();
      expect(notificationCard()).toBeNull();
      // Deferred, not consumed — the first run has not answered anything on the user's
      // behalf, so neither card may have spent one of its two showings.
      expect(await AsyncStorage.getItem(LOCATION_HINT_KEY)).toBeNull();
      expect(await AsyncStorage.getItem(NOTIFICATION_HINT_KEY)).toBeNull();
    },
    MAP_RENDER_TIMEOUT,
  );

  /** A town from the list, then past reminders and the widget without answering either. */
  async function walkPastTheQuestions(): Promise<void> {
    for (const label of ['Sök ort', /^Malmö,/, 'Fortsätt', 'Inte nu', 'Klar']) {
      await fireEvent.press(screen.getByLabelText(label));
    }
  }

  it(
    'asks nothing more in the session that finishes the first run',
    async () => {
      setPermissions('undetermined', 'undetermined');

      await launchMap(false);
      await walkPastTheQuestions();
      // The run has handed over: the map and its dock are the reader's.
      expect(screen.queryByRole('header', { name: 'Välj ort' })).toBeNull();
      expect(screen.getByLabelText(/^(Dölj bönetider|Visa alla bönetider)$/)).toBeTruthy();
      await runOfferSequence();

      // The reader passed the reminder question a moment ago. Its card waits for another day,
      // and has not spent one of its showings on this one.
      expect(locationCard()).toBeNull();
      expect(notificationCard()).toBeNull();
      expect(await AsyncStorage.getItem(NOTIFICATION_HINT_KEY)).toBeNull();
      expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    },
    MAP_RENDER_TIMEOUT,
  );

  // The asymmetry that lets the two surfaces coexist: answering the OS closes a question for
  // good, walking past it in the first run leaves it open for the map's calmer card.
  it(
    'offers the reminder card on the next launch to a reader who walked past it in the first run',
    async () => {
      setPermissions('undetermined', 'undetermined');
      await launchMap(false);
      await walkPastTheQuestions();
      await runOfferSequence();
      await screen.unmount();

      // A new process: the introduction is on record, and the launch counts as one.
      resetNotificationLaunchCountForTests();
      resetLocationLaunchCountForTests();
      await launchMap(false);
      expect(screen.queryByRole('header', { name: 'Välj ort' })).toBeNull();
      await runOfferSequence();

      // The town was named by hand, so GPS is not asked for on top of it (contract 4).
      expect(locationCard()).toBeNull();
      expect(notificationCard()).toBeTruthy();
      const stored = JSON.parse((await AsyncStorage.getItem(NOTIFICATION_HINT_KEY)) as string);
      expect(stored).toEqual({ launches: 1, shown: 1, resolved: false });
    },
    MAP_RENDER_TIMEOUT,
  );
});

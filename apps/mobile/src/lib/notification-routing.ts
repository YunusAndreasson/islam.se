// Where a tapped prayer alert lands you.
//
// The body of the alert is a prayer time, so a tap shows the Bönetider screen; its one
// button, »Visa qibla«, opens the compass. A COLD launch gets the first for free: the "/"
// route redirects there (src/app/index.tsx). A WARM app does not. Tapping an alert while
// Inställningar, Qibla or the mosque-correction sheet is open simply foregrounds that sheet.
//
// Hence one listener, registered for the app's lifetime. It uses the door the widgets use:
// `dismissTo` with a `shortcut`. The map is the root of the stack and `navigate` only reuses
// the CURRENT route, so over an open sheet it stacked a second map. The shortcut makes the map
// leave whatever town, day or hour was being previewed, and opens Qibla once it is on screen.
//
// The same listener reports the tap as Notification Opened — the measure of whether the
// reminders bring readers back. Only taps: an alert that is delivered and left alone sends
// nothing, and nothing here runs in the background refresh task.
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { AppState } from 'react-native';

import { ANALYTICS_EVENTS, afterAppOpen, analytics } from '@/lib/analytics';
import { appLaunch } from '@/lib/analytics/lifecycle';
import { subscribeNotificationResponses } from '@/lib/notification-handlers';
import { clearPastReminders, OPEN_QIBLA_ACTION } from '@/lib/notifications';
import { PRAYER_ORDER, type PrayerKey } from '@/lib/prayer-times';

/** The home screen — the map with the prayer dock. */
const PRAYER_TIMES_ROUTE = '/bonetider';

/** The button's earlier meaning, »Visa bönetider«. Alerts already on the lock screen when the
 *  app was updated still send it. */
const OPEN_PRAYER_TIMES_ACTION = 'open-prayer-times';

/** Return to the map and let it act on the shortcut, swallowing the failure if the navigator
 *  isn't ready yet (a response can arrive before the root layout has mounted its stack). */
export function routeToMap(shortcut: 'times' | 'qibla'): void {
  try {
    router.dismissTo({ pathname: PRAYER_TIMES_ROUTE, params: { shortcut } });
  } catch {
    // Nothing to recover: the user is already looking at whatever the app showed.
  }
}

/** On a cold launch the "/" gate decides when the map opens. It passes a shortcut along, and if
 *  the map is already there it reads the same parameter. Deferred, because this runs in the
 *  root's own mount effect and expo-router refuses calls until that first render is done. */
function openQiblaAfterLaunch(): void {
  setTimeout(() => {
    try {
      router.setParams({ shortcut: 'qibla' });
    } catch {
      // The map opens, one tap away from Qibla.
    }
  }, 0);
}

/** Which alert was tapped, as the slot key the scheduler put in its data: a prayer, the
 *  sunrise marker or the night's last third. Anything else is 'other', never echoed. */
export function notificationPrayer(data: unknown): PrayerKey | 'lastThird' | 'other' {
  const key = typeof data === 'object' && data !== null ? (data as { key?: unknown }).key : undefined;
  if (key === 'lastThird') return key;
  return PRAYER_ORDER.find((slot) => slot === key) ?? 'other';
}

/** The alert itself, its »Visa qibla« button, or the earlier »Visa bönetider« one. */
export function notificationAction(actionIdentifier: string | undefined): 'tap' | 'qibla' | 'button' | 'other' {
  if (actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) return 'tap';
  if (actionIdentifier === OPEN_QIBLA_ACTION) return 'qibla';
  return actionIdentifier === OPEN_PRAYER_TIMES_ACTION ? 'button' : 'other';
}

// A cold tap can reach us twice — as the launch response read at mount, and again through
// the listener — so each request is reported once. The OS also keeps handing out the last
// response, so a root that mounts again must not open Qibla for a tap from this morning.
const reported = new Set<string>();

function reportOpened(
  response: Notifications.NotificationResponse | null | undefined,
  cold: boolean,
): void {
  try {
    const request = response?.notification?.request;
    if (!request || reported.has(request.identifier)) return;
    reported.add(request.identifier);
    const properties = {
      prayer: notificationPrayer(request.content?.data),
      action: notificationAction(response.actionIdentifier),
      cold,
    };
    afterAppOpen(() => {
      void analytics.track(ANALYTICS_EVENTS.NOTIFICATION_OPENED, properties);
    });
  } catch {
    // Analytics never stands between a tap and the prayer times.
  }
}

/**
 * Start routing notification taps to Bönetider. Returns the unsubscribe.
 *
 * Fires for a tap on the alert itself AND for its action button — expo-notifications
 * reports both through the same response listener, distinguished only by
 * `actionIdentifier`.
 *
 * A tap that STARTED the app is normally already waiting as the last response when this
 * mounts, so it is reported from there as cold. One that arrives through the listener is
 * cold only in the first moments of a launch (see appLaunch.isLaunchMoment): expo can hand
 * the launch response to a listener added after it landed.
 *
 * Opening the app also answers the alerts that are over, so they are taken down here.
 */
export function subscribeNotificationRouting(): () => void {
  const clear = (state = AppState.currentState) => {
    if (state === 'active') void clearPastReminders();
  };
  clear();
  const appState = AppState.addEventListener('change', clear);
  const unsubscribe = subscribeNotificationResponses(
    (response) => {
      if (response.actionIdentifier === OPEN_QIBLA_ACTION &&
        !reported.has(response.notification.request.identifier)) openQiblaAfterLaunch();
      reportOpened(response, true);
    },
    (response) => {
      routeToMap(response.actionIdentifier === OPEN_QIBLA_ACTION ? 'qibla' : 'times');
      reportOpened(response, appLaunch.isLaunchMoment(Date.now()));
    },
  );
  return () => {
    appState.remove();
    unsubscribe();
  };
}

// The launch's soft ask: the ONE question this launch has earned the right to ask, or
// none — a daily user whose answers are in sees nothing at all on a cold launch.
//
// The app has two (location, reminders) and they share one screen, so they form an ORDERED
// QUEUE with room for at most one card per launch. Two unprompted cards must never stack,
// and showing them back-to-back in one session would read as an interrogation. Location goes
// first because it is a prerequisite for the other being worth anything: a reminder for the
// wrong city's Fajr is a reminder at the wrong time. Each hint keeps its OWN launch counter
// (see lib/hints), so the notification card's one retry is not burned by the launches the
// location card took — the queue defers it rather than consuming it.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { ANALYTICS_EVENTS, analytics, type PermissionKind } from '@/lib/analytics';
import { noteLocationLaunch, noteLocationShown, shouldShowLocationHint } from '@/lib/location-hint';
import { getLocationPermissionState } from '@/lib/location/permission';
import {
  noteNotificationLaunch,
  noteNotificationShown,
  remindersOfferable,
  shouldShowNotificationHint,
} from '@/lib/notification-hint';
import { getNotificationPermissionState } from '@/lib/notifications';
import type { LocationMode } from '@/lib/settings/types';

// One beat after the map settles: long enough that the card lands on a still screen, as the
// next thing rather than alongside the first paint.
const HINT_DELAY_MS = 1000;

/** The queue's decision, as one async function so the gate effect below reads as a
 *  sequence rather than a nest of conditionals. Returns null when this launch has nothing
 *  worth asking, otherwise the card and which of its two showings this is.
 *
 *  Both branches ask the same three questions in the same order: is the feature still
 *  worth offering, would the card's button do anything, and does this hint's own frequency
 *  policy allow another showing? For location that means 'undetermined' ONLY — a granted
 *  user needs no card, and a hard-denied one can no longer be prompted (iOS spends its
 *  single dialog once), so offering a button that would silently do nothing is worse than
 *  staying quiet; both keep to Inställningar, which has the system-settings door. For
 *  reminders the card is about the SETTING, which ships off, so it is also offered on an
 *  Android phone that granted notifications without asking: see remindersOfferable. */
async function pickOffer(
  locationMode: LocationMode,
  notificationsEnabled: boolean,
): Promise<{ permission: PermissionKind; showing: number } | null> {
  // Skipped entirely in manual mode: the user has already named their city, and asking for
  // GPS on top of that second-guesses them.
  if (locationMode === 'gps' && (await getLocationPermissionState()) === 'undetermined') {
    const record = await noteLocationLaunch();
    if (shouldShowLocationHint(record)) return { permission: 'location', showing: record.shown + 1 };
  }
  // Reminders already on — there is nothing to offer, so nothing to introduce.
  if (!notificationsEnabled && remindersOfferable(await getNotificationPermissionState(), Platform.OS)) {
    const record = await noteNotificationLaunch();
    if (shouldShowNotificationHint(record)) {
      return { permission: 'notifications', showing: record.shown + 1 };
    }
  }
  return null;
}

/**
 * @param armed Whether a card may come up now. May flip freely (a mosque card opening, a day
 * step) until the offer is committed; a teardown before that spends no showing.
 */
export function useSoftAsk(armed: boolean, locationMode: LocationMode, notificationsEnabled: boolean) {
  const [offer, setOffer] = useState<PermissionKind | null>(null);
  // Once played (or the card dismissed/answered) the sequence must not restart this
  // session, even though the conditions all go on being true.
  const done = useRef(false);
  useEffect(() => {
    if (!armed || done.current) return;
    let alive = true;
    const start = setTimeout(() => {
      void (async () => {
        const picked = await pickOffer(locationMode, notificationsEnabled);
        if (!alive || !picked) return;
        // Nothing may await between that liveness check and the hand-off: the user only
        // ever gets two showings, and recording one that a teardown then cancelled would
        // spend a showing on a sequence nobody saw. Commit first, persist afterwards.
        done.current = true;
        setOffer(picked.permission);
        void analytics.track(ANALYTICS_EVENTS.PERMISSION_CARD_SHOWN, picked);
        await (picked.permission === 'location' ? noteLocationShown() : noteNotificationShown());
      })();
    }, HINT_DELAY_MS);
    return () => {
      alive = false;
      clearTimeout(start);
    };
  }, [armed, locationMode, notificationsEnabled]);

  const close = useCallback(() => setOffer(null), []);
  // A question answered somewhere else (a town chosen from the dock, reminders turned on in
  // Inställningar) is no longer a question, and undoing the answer does not ask it again.
  const answered = offer === 'location' ? locationMode !== 'gps' : notificationsEnabled;
  if (offer && answered) setOffer(null);
  return { card: answered ? null : offer, close };
}

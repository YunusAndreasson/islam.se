// Reminders are on, but they will not reach the reader. The app used to say so only inside
// Påminnelser, which nobody opens to look for a fault they do not know of.
import { createSoftAskStore } from './hints';
import { alertsPerDay, getNotificationPermissionState, reminderChannelBlocked } from './notifications';
import { remindersFailed } from './reminder-failure';
import type { PrayerSettings } from './settings/types';

/** `unasked`: the phone has not been asked, as after a move to a new one, so the app still can.
 *  `blocked`: turned off in the phone's settings. `failed`: the schedule could not be set. */
export type ReminderTrouble = 'unasked' | 'blocked' | 'failed';

export async function readReminderTrouble(settings: PrayerSettings): Promise<ReminderTrouble | null> {
  if (!settings.notifications.enabled || alertsPerDay(settings.notifications) === 0) return null;
  const permission = await getNotificationPermissionState();
  if (permission === 'undetermined') return 'unasked';
  if (permission === 'denied' || (permission === 'granted' && await reminderChannelBlocked(settings))) return 'blocked';
  return remindersFailed() ? 'failed' : null;
}

/** How often the map may say that the phone stops the reminders. Some readers mean it to, so it
 *  is the soft asks' calm rhythm. It starts over once the reminders have been let through. */
export const blockedHint = createSoftAskStore('remindersBlockedHintSeen:v1');

// Reminders are one shared preference, even when the control moves between
// introduction, map hint and settings. An older screen's pending OS answer must
// never replace a choice made in a newer screen.
let notificationPreferenceIntent = 0;
export function beginNotificationPreferenceIntent(): () => boolean {
  const intent = ++notificationPreferenceIntent;
  return () => intent === notificationPreferenceIntent;
}

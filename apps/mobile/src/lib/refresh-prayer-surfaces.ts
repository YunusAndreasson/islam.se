import { refreshDisplayZone } from '@/lib/device-zone';
import { readStoredFix } from '@/lib/location/gps-cache';
import { resolveLocation } from '@/lib/location/resolve';
import { clearPastReminders, syncPrayerNotifications } from '@/lib/notifications';
import { loadSettings } from '@/lib/settings/store';
import { syncPrayerLiveActivity } from '@/widget/live-activity';
import { syncPrayerWidget } from '@/widget/sync';
import { syncAndroidPrayerNotification } from '@/widget/android-ongoing';

export async function refreshPrayerSurfaces(): Promise<boolean> {
  const settings = await loadSettings();

  // No React, no provider, and no asking the OS for a position — a background wake-up is
  // not a moment to start the GPS. resolveLocation is the same table the app and the
  // widget resolve through, fed from the cached fix, so a background re-schedule lands on
  // the same coordinate and place name the reader last saw on screen.
  const fix = settings.locationMode === 'gps' ? await readStoredFix().catch(() => undefined) : null;
  // Never replace a valid schedule with Stockholm on a failed or damaged read. Disabled
  // reminders still need cancellation, which does not depend on coordinates.
  if (fix === undefined && (settings.notifications.enabled || settings.fajrAlarm.daily || settings.fajrAlarm.exception)) return false;
  const { coords, label } = resolveLocation(
    settings.locationMode,
    settings.manualLocation,
    fix ?? null,
  );
  refreshDisplayZone();

  // When reminders are off, reconciliation finishes any cancellation interrupted
  // as the app backgrounded. It never asks permission or creates alerts in that case.
  const alertsReady = await syncPrayerNotifications(coords, settings);
  // Opening the app takes down the reminders that are over. A reader who never opens it keeps
  // every one of them, and Android shows nothing new from an app that has 50 showing.
  await clearPastReminders();

  if (fix === undefined) {
    await syncAndroidPrayerNotification(coords, settings);
    return false;
  }
  await syncPrayerWidget(coords, settings, label);
  await syncPrayerLiveActivity(coords, settings, Date.now(), { canStart: false });
  await syncAndroidPrayerNotification(coords, settings);
  return alertsReady;
}

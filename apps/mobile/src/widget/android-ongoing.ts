// Quiet Android counterpart to the iOS Live Activity, posted by our own module
// (modules/prayer-widget, PrayerCountdownModule) with the system's template and clock. The
// system removes it at the prayer instant, including while JS is suspended. Existing reminders
// stay separate and retain their own sound, delivery and pending-request budgets.
import { requireOptionalNativeModule } from 'expo';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { ensureChannelGroup, getNotificationPermissionState, isAlertEnabled } from '@/lib/notifications';
import type { LatLng } from '@/lib/prayer-times';
import type { PrayerSettings } from '@/lib/settings/types';
import type { PrayerActivityProps } from '@/widgets/PrayerLiveActivity';
import { PRAYER_COUNTDOWN_URL } from './links';
import { activityTargetAt, type ActivityTarget } from './payload';
import { prayerActivityPropsAt } from './live-activity';

const CHANNEL_ID = 'prayer-upcoming-v1';
interface CountdownModule {
  /** Posts or replaces it, unless the reader has swiped it away for this very `prayer`. */
  show(prayer: string, channel: string, title: string, text: string | null, atMs: number, url: string): Promise<void>;
  clear(): Promise<void>;
}
const native = requireOptionalNativeModule<CountdownModule>('PrayerCountdown');
let channelCreated = false;
let syncGeneration = 0;

export async function syncAndroidPrayerNotification(
  coords: LatLng,
  settings: PrayerSettings,
  now: number = Date.now(),
  current?: ActivityTarget,
): Promise<void> {
  if (Platform.OS !== 'android' || !native) return;
  const generation = ++syncGeneration;
  try {
    let props: PrayerActivityProps | null = null;
    if (settings.notifications.enabled && await getNotificationPermissionState() === 'granted') {
      props = prayerActivityPropsAt(coords, settings, now,
        current ?? activityTargetAt(coords, settings, now, settings.notifications.fajrWindowEnd));
      if (props && !isAlertEnabled(settings.notifications, props.nextKey)) props = null;
    }
    if (props && !channelCreated) {
      await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
        name: 'Nästa bön',
        description: 'Nästa bönetid visas tyst tills tiden är inne.',
        // Beside the reminders' own channels in the phone's settings.
        groupId: await ensureChannelGroup(),
        importance: Notifications.AndroidImportance.LOW,
        sound: null,
        enableVibrate: false,
        showBadge: false,
      });
      channelCreated = true;
    }
    // The module runs its calls in order, so only the newest sync may reach it.
    if (generation !== syncGeneration) return;
    if (!props) return await native.clear();
    await native.show(
      // Not the exact time: a position that moves it by a minute must not bring it back.
      `${props.nextKey} ${new Date(props.nextAtMs).toDateString()}`,
      CHANNEL_ID,
      `${props.isMarker ? 'Fajr slutar' : props.nextArabic} ${props.nextTime}`,
      props.followingArabic && props.followingTime ? `Därefter ${props.followingArabic} ${props.followingTime}` : null,
      props.nextAtMs,
      PRAYER_COUNTDOWN_URL,
    );
  } catch {
    // Missing native support or revoked permission must never affect prayer alerts.
  }
}

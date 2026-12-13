// Native surfaces need reconciliation when a prayer arrives even if the app
// remains open. These timers run only in the foreground; they cannot provide a
// closed-app ActivityKit expiry. The activity already carries a dismissal date.
import { useEffect, useEffectEvent } from 'react';
import { AppState, Platform } from 'react-native';

import { useAlarmStatus } from '@/lib/fajr-alarm';
import { useDeviceClockRevision } from '@/lib/device-zone';
import type { LatLng } from '@/lib/prayer-times';
import { computeSignature, notificationSignature } from '@/lib/settings/compute-signature';
import type { PrayerSettings } from '@/lib/settings/types';
import { syncAndroidPrayerNotification } from './android-ongoing';
import { LIVE_ACTIVITY_WINDOW_MS, syncPrayerLiveActivity } from './live-activity';
import { activityTargetAt, liveActivityPayloadAt } from './payload';

export function usePrayerActivitySync(
  coords: LatLng,
  settings: PrayerSettings,
  loaded: boolean,
): void {
  const clockRevision = useDeviceClockRevision();
  // These surfaces show no Hijri date and use the native environment's appearance.
  // Cosmetic widget changes must not rebuild their payloads or restart their timers.
  const signature = Platform.OS === 'ios' ? computeSignature(settings) : notificationSignature(settings);
  const { active, confirmed } = useAlarmStatus();
  const key = `${active}|${confirmed[0]?.at}|${signature}|${coords.latitude},${coords.longitude}`;
  const reconcile = useEffectEvent((foreground: boolean) => {
    const now = Date.now();
    // Keep cancellation on startup/resume, but disabled Android reminders
    // need no prayer computations or wakeups at future prayer boundaries.
    if (Platform.OS === 'android' && !settings.notifications.enabled) {
      void syncAndroidPrayerNotification(coords, settings, now);
      return null;
    }
    const resolvePayload = Platform.OS === 'ios' ? liveActivityPayloadAt : activityTargetAt;
    const current = resolvePayload(coords, settings, now);
    if (Platform.OS === 'ios') {
      void syncPrayerLiveActivity(coords, settings, now, { canStart: foreground, current });
    } else {
      void syncAndroidPrayerNotification(coords, settings, now, current);
    }
    const { nextAtMs } = current;
    // Enter the one-hour window, then clean up just after the prayer. The extra
    // second crosses the selector's at-or-after boundary without a timer spin.
    const boundary = nextAtMs == null ? now + LIVE_ACTIVITY_WINDOW_MS
      : nextAtMs - LIVE_ACTIVITY_WINDOW_MS > now ? nextAtMs - LIVE_ACTIVITY_WINDOW_MS
        : nextAtMs + 1000;
    return Math.max(1000, boundary - now);
  });

  useEffect(() => {
    if (!loaded || (Platform.OS !== 'ios' && Platform.OS !== 'android')) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = (state = AppState.currentState) => {
      clearTimeout(timer);
      timer = undefined;
      const foreground = state === 'active';
      // Locking normally emits inactive and then background. The banner
      // already has its dismissal date, so neither edge needs a new schedule.
      if (Platform.OS === 'ios' && !foreground) return;
      const delay = reconcile(foreground);
      if (foreground && delay != null) timer = setTimeout(() => refresh('active'), delay);
    };
    refresh();
    const subscription = AppState.addEventListener('change', refresh);
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [loaded, key, clockRevision]);
}

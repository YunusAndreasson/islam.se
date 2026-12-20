// "Reminders are on" is a claim; this is the evidence.
//
// After a grant the app does not say so until it has read back, from the OS, a pending alert
// for the reader's place with a date on it. That is the difference between a switch that
// moved and a notification that will arrive: a blocked channel, a full alarm table or a
// schedule that failed to register all leave the switch on and the phone silent.
import { useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';

import { notifyScheduleVerified } from '@/lib/analytics/return-setup';
import { useDeviceClockRevision } from '@/lib/device-zone';
import { useAlarmStatus } from '@/lib/fajr-alarm';
import { useLocation } from '@/lib/location/context';
import { getExactAlarmState, type NextAlert, upcomingPrayerAlerts, verifyPrayerSchedule } from '@/lib/notifications';
import { useSettings } from '@/lib/settings/context';

type Exact = Awaited<ReturnType<typeof getExactAlarmState>>;
interface Proof { context: string; alerts: NextAlert[]; channelBlocked?: boolean; exact: Exact }

/**
 * @param active Whether the surface showing the evidence is on screen.
 * @param now The instant the surface is showing, and `live` whether that is the real now:
 *   an alert is only evidence while it is still ahead of both.
 */
export function useVerifiedReminders(active: boolean, now: number, live: boolean) {
  const { coords, source } = useLocation();
  const { settings, settingsReady } = useSettings();
  const clockRevision = useDeviceClockRevision();
  const alarm = useAlarmStatus();
  const enabled = settings.notifications.enabled;
  const personal = source !== 'default';
  const context = JSON.stringify([coords, settings, clockRevision]);
  const [attempt, setAttempt] = useState(0);
  const [observedAt, setObservedAt] = useState(() => Date.now());
  const [proof, setProof] = useState<Proof | null>(null);
  // Evidence belongs to one place, one set of choices and one clock. Any of them changing
  // makes it evidence about something else.
  if (proof && (!active || !enabled || proof.context !== context)) setProof(null);

  useEffect(() => {
    if (!active || !settingsReady || !enabled || !personal) return;
    let current = true;
    void Promise.all([verifyPrayerSchedule(coords, settings), getExactAlarmState()]).then(([evidence, exact]) => {
      if (!current) return;
      setObservedAt(Date.now());
      setProof({ context, alerts: evidence.alerts, exact, channelBlocked: evidence.channelBlocked });
      if (evidence.alerts.length) notifyScheduleVerified();
    }).catch(() => { if (current) setProof({ context, alerts: [], exact: 'unknown' }); });
    return () => { current = false; };
  }, [enabled, personal, settingsReady, active, coords, settings, context, attempt]);

  // Back from the system's settings: whatever was read before may no longer hold.
  useEffect(() => {
    if (!active || !enabled) return;
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') { setProof(null); setAttempt(n => n + 1); }
    });
    return () => sub.remove();
  }, [active, enabled]);

  const verified = active && enabled && proof?.context === context
    ? proof.alerts.filter(a => a.fireAt.getTime() > Math.max(observedAt, live ? now : 0)) : [];
  const first = verified[0];
  const firstFire = first?.fireAt.getTime();
  // The first alert firing makes the second one the next: look again at that moment.
  useEffect(() => {
    if (!firstFire) return;
    const timer = setTimeout(() => setObservedAt(Date.now()),
      Math.min(2_147_483_647, Math.max(1, firstFire - Date.now())));
    return () => clearTimeout(timer);
  }, [firstFire, observedAt]);

  const missing = useMemo(() => {
    if (!proof || !enabled) return false;
    const choices = upcomingPrayerAlerts(coords, settings, Math.max(now, observedAt));
    return Object.entries(settings.notifications.prayers).some(([key, selected]) => {
      if (!selected) return false;
      const expected = choices.find(a => a.key === key);
      if (!expected) return true;
      const fire = expected.fireAt.getTime();
      // A Fajr alarm set for the same minute takes the notification's place (the scheduler
      // leaves it out, so the phone does not sound twice). Fajr is then covered by an alarm
      // the system has confirmed, not missing. This used to tell every reader with a Fajr
      // alarm that their reminders could not all be confirmed.
      if (key === 'fajr' && alarm.confirmed.some(row => row.at === fire)) return false;
      return !proof.alerts.some(a => a.key === key && a.fireAt.getTime() === fire);
    });
  }, [proof, enabled, coords, settings, now, observedAt, alarm.confirmed]);

  return {
    /** The read has not come back yet. */
    checking: enabled && !proof,
    /** The next alert the OS holds, or undefined when none could be confirmed. */
    first,
    /** At least one chosen prayer has no matching alert. */
    missing,
    exact: proof?.exact,
    channelBlocked: !!proof?.channelBlocked,
    /** Whether the OS holds a confirmed alert for this prayer at this time. */
    holds: (at: Date, key: string) => verified.some(a => a.key === key && a.at.getTime() === at.getTime()),
    retry: () => { setProof(null); setAttempt(n => n + 1); },
  };
}
